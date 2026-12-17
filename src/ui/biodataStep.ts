import { crossCheck, type Sources } from '../biodata/crossCheck';
import { fmtLong, fmtShort, fromIso, toIso, type YMD } from '../biodata/dates';
import { charDiff, describeDiff } from '../biodata/diff';
import { checkAddress, checkNik, cleanLinkedIn, cleanName, cleanPlace, JUDUL_TA, passportFields, type FieldEval } from '../biodata/fields';
import { item, type CheckItem } from '../core/result';
import { parseIjazah, type IjazahData } from '../ocr/ijazahParser';
import { parseKtp, type KtpData } from '../ocr/ktpParser';
import { findNameInIjazah, type NameMatch } from '../ocr/nameMatch';
import type { BBox, Extracted, OcrLine } from '../ocr/types';
import { rules } from '../rules';
import type { AnyCanvas } from '../util/canvas';
import { bus } from './bus';
import { esc, renderGroupedItems, saveBlob, toast } from './dom';
import { out } from './outputs';
import { store } from './store';

type Src = 'ijazah' | 'ktp' | 'diketik' | 'otomatis';
type Key = 'nama' | 'tempat' | 'tanggal' | 'nik' | 'alamat' | 'kodepos' | 'wn' | 'paspor' | 'pasporBerlaku' | 'ayah' | 'ibu' | 'linkedin';

interface Field {
  raw: string;
  src: Src;
  conf: number | null;
  bbox: BBox | null;
  from: 'ijazah' | 'ktp' | null;
  candidates: Extracted[];
  /** Wajib dicek ulang (misalnya bacaan NIK tidak sepakat). */
  review: boolean;
}

interface RowDef { key: Key; no: string; label: string; hint: string; type?: 'text' | 'date' | 'select' | 'textarea'; inputmode?: string; placeholder?: string }
const ROWS: RowDef[] = [
  { key: 'nama', no: '1', label: 'Nama', hint: 'Sama persis dengan ijazah S1, tanpa gelar', placeholder: 'Contoh: Joni Iskandar' },
  { key: 'tempat', no: '2', label: 'Tempat lahir', hint: 'Sama dengan ijazah S1, ditulis lengkap', placeholder: 'Contoh: Bandar Lampung' },
  { key: 'tanggal', no: '3', label: 'Tanggal lahir', hint: 'Sama dengan ijazah S1', type: 'date' },
  { key: 'nik', no: '4', label: 'NIK', hint: 'Sesuai KTP, 16 digit', inputmode: 'numeric' },
  { key: 'alamat', no: '5', label: 'Alamat domisili', hint: 'Boleh sama atau beda dengan KTP; lengkap', type: 'textarea' },
  { key: 'kodepos', no: '5', label: 'Kode pos', hint: 'Wajib; KTP tidak memuat kode pos', inputmode: 'numeric', placeholder: '5 digit' },
  { key: 'wn', no: '6', label: 'Kewarganegaraan', hint: 'Sesuai kewarganegaraan', type: 'select' },
  { key: 'paspor', no: '7', label: 'Nomor paspor', hint: 'Hanya WNA; WNI diisi "-"' },
  { key: 'pasporBerlaku', no: '8', label: 'Tanggal berlaku paspor', hint: 'Boleh kosong atau "-"' },
  { key: 'ayah', no: '9', label: 'Nama ayah', hint: 'Wajib diisi' },
  { key: 'ibu', no: '10', label: 'Nama gadis ibu kandung', hint: 'Wajib diisi' },
  { key: 'linkedin', no: '11', label: 'Tautan LinkedIn', hint: 'Diawali https://www.linkedin.com/in/', placeholder: 'linkedin.com/in/nama-kamu' },
];

const SRC_LABEL: Record<Src, string> = { ijazah: 'dari ijazah', ktp: 'dari KTP', diketik: 'diketik', otomatis: 'otomatis' };
const LOW = rules.ocr.lowConf;

export function mountBiodataStep(root: HTMLElement) {
  const f = {} as Record<Key, Field>;
  for (const r of ROWS) f[r.key] = { raw: '', src: 'diketik', conf: null, bbox: null, from: null, candidates: [], review: false };
  f.wn.raw = 'WNI'; f.wn.src = 'otomatis';

  let ij: IjazahData | null = null, kt: KtpData | null = null;
  let ijLines: OcrLine[] | null = null;
  /** Nama KTP yang dicari di ijazah; null jika KTP belum terbaca. */
  let nm: NameMatch | null = null;
  const images: Partial<Record<'ijazah' | 'ktp', AnyCanvas>> = {};
  const ignore = { ijazah: false, ktp: false };
  let hasNameDoc = false;
  const manual = [{ key: 'bio-linkedin', label: 'Tautan LinkedIn sudah dibuka dari perangkat lain atau mode penyamaran dan profilnya tampil', done: false }];

  root.insertAdjacentHTML('beforeend', `
<section class="step" id="langkah-2" aria-labelledby="h-bio">
  <h2 id="h-bio">Langkah 2 · Biodata</h2>
  <p class="lead">Isian terisi otomatis dari ijazah dan KTP yang kamu unggah di Langkah 1, dan tetap bisa diedit. Urutannya sama dengan formulir SIMASTER. Salin tiap isian dari kolom "Siap disalin".</p>
  <p class="muted" id="bioOcr">Unggah ijazah dan KTP di Langkah 1 supaya isian terisi otomatis.</p>
  <div class="fields">${ROWS.map(rowHtml).join('')}
    <div class="frow"><div class="flabel">12–13. Judul tugas akhir (Indonesia dan Inggris)<small>Diisi "-", bukan judul skripsi S1</small></div>
      <div class="ready">Siap disalin: <b>${JUDUL_TA}</b> <button class="small" data-copy-text="${JUDUL_TA}">Salin</button></div></div>
  </div>
  <h3>Cek silang ijazah, KTP, dan isian</h3>
  <div id="silang" class="silang"><p class="muted">Muncul setelah ijazah dan KTP terbaca.</p></div>
  <div class="row"><button id="cpAll" class="primary">Salin semua</button><button id="dlCard">Unduh kartu data (.txt)</button></div>
  <h3>Cek sendiri</h3>
  <div class="checks" id="bioChecks"><label><input type="checkbox" data-check="bio-linkedin"> <span>${esc(manual[0].label)}</span></label></div>
</section>`);

  function rowHtml(r: RowDef) {
    const id = `in-${r.key}`;
    const input = r.type === 'textarea' ? `<textarea id="${id}" rows="2" data-k="${r.key}"></textarea>`
      : r.type === 'select' ? `<select id="${id}" data-k="${r.key}"><option value="WNI">WNI</option><option value="WNA">WNA</option></select>`
      : `<input id="${id}" data-k="${r.key}" type="${r.type === 'date' ? 'date' : 'text'}" autocomplete="off" ${r.inputmode ? `inputmode="${r.inputmode}"` : ''} placeholder="${esc(r.placeholder ?? '')}">`;
    return `<div class="frow" id="row-${r.key}">
      <label class="flabel" for="${id}">${r.no}. ${esc(r.label)}<small>${esc(r.hint)}</small></label>
      <div class="fin">${input}<span class="src" data-src="${r.key}"></span></div>
      ${r.key === 'nama' ? '<div class="nameinfo" data-nameinfo hidden></div>' : ''}
      <div class="ocrcrop" data-crop="${r.key}" hidden><span class="muted">Potongan asal, bandingkan huruf demi huruf:</span><canvas></canvas></div>
      <div class="cands" data-cands="${r.key}" hidden></div>
      <div class="ready" data-ready="${r.key}"></div>
      <div data-items="${r.key}"></div>
    </div>`;
  }

  const el = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const inp = (k: Key) => el<HTMLInputElement>(`#in-${k}`);

  // ---------- nilai siap salin per isian ----------
  const birth = (): YMD | null => fromIso(f.tanggal.raw);
  const wna = () => f.wn.raw === 'WNA';
  function evalField(k: Key): FieldEval & { extra?: string } {
    const raw = f[k].raw;
    switch (k) {
      case 'nama': {
        const e = cleanName(raw);
        if (nm && !nm.found && ij && !ignore.ijazah && f.nama.src === 'ktp') {
          e.items.push(item('nama-ijazah', 'perhatikan', 'Nama dari KTP tidak ditemukan di ijazah',
            'Bisa karena nama di ijazah berbeda dengan KTP, atau foto ijazah kurang jelas terbaca.',
            'Cocokkan isian huruf demi huruf dengan nama di ijazah S1. SIMASTER mengikuti ijazah S1.'));
        }
        return e;
      }
      case 'tempat': return cleanPlace(raw);
      case 'tanggal': { const d = birth(); return d ? { value: fmtShort(d), items: [], extra: fmtLong(d) } : { value: '', items: [] }; }
      case 'nik': return checkNik(raw, birth());
      case 'alamat': return checkAddress(raw, f.kodepos.raw);
      case 'kodepos': return { value: raw.replace(/\D/g, ''), items: [] };
      case 'wn': return { value: raw, items: [] };
      case 'paspor': return passportFields(f.wn.raw, f.paspor.raw, f.pasporBerlaku.raw).paspor;
      case 'pasporBerlaku': return passportFields(f.wn.raw, f.paspor.raw, f.pasporBerlaku.raw).berlaku;
      case 'ayah': case 'ibu': return { value: raw.trim() ? cleanName(raw).value : '', items: [] };
      case 'linkedin': return cleanLinkedIn(raw);
    }
  }
  const required = (k: Key) => ['nama', 'tempat', 'tanggal', 'nik', 'alamat', 'ayah', 'ibu', 'linkedin'].includes(k) || (k === 'paspor' && wna());

  function renderField(k: Key) {
    const fd = f[k];
    const e = evalField(k);
    const low = fd.src !== 'diketik' && ((fd.conf !== null && fd.conf < LOW) || fd.review);
    el(`[data-src="${k}"]`).innerHTML = fd.src === 'diketik' && !fd.raw ? ''
      : `${esc(SRC_LABEL[fd.src])}${fd.conf !== null && fd.src !== 'diketik' ? ` · yakin ${Math.round(fd.conf)}%` : ''}${low ? ' · <b class="low">cek ulang</b>' : ''}`;
    // potongan gambar asal untuk isian berkeyakinan rendah
    const crop = el(`[data-crop="${k}"]`);
    const img = fd.from ? images[fd.from] : undefined;
    const nameDiff = k === 'nama' && fd.src === 'ijazah' && !!nm?.found && !nm.same;
    crop.hidden = !((low || nameDiff) && fd.bbox && img);
    if (!crop.hidden && fd.bbox && img) {
      const b = fd.bbox, pad = 8;
      const w = Math.min(img.width, b.x1 - b.x0 + pad * 2), h = Math.min(img.height, b.y1 - b.y0 + pad * 2);
      const cv = crop.querySelector('canvas')!;
      const k2 = Math.min(1, 520 / w);
      cv.width = Math.round(w * k2); cv.height = Math.round(h * k2);
      cv.getContext('2d')!.drawImage(img as CanvasImageSource, Math.max(0, b.x0 - pad), Math.max(0, b.y0 - pad), w, h, 0, 0, cv.width, cv.height);
    }
    if (k === 'nama') renderNameInfo();
    // kandidat lain dari ijazah
    const cands = el(`[data-cands="${k}"]`);
    const others = fd.candidates.filter((c) => c.value.toLowerCase() !== fd.raw.toLowerCase()).slice(0, 3);
    cands.hidden = !others.length || fd.src === 'diketik';
    cands.innerHTML = others.length ? `<span class="muted">Alat ragu. Kandidat lain dari ijazah:</span> ${others.map((c) => `<button class="small" data-pick="${k}" data-v="${esc(c.value)}">${esc(c.value)}</button>`).join(' ')}` : '';
    // siap disalin
    const ready = el(`[data-ready="${k}"]`);
    if (k === 'kodepos') { ready.innerHTML = ''; }
    else if (!e.value) ready.innerHTML = required(k) ? '<span class="muted">Belum diisi</span>' : '';
    else ready.innerHTML = `Siap disalin: <b>${esc(e.value)}</b> <button class="small" data-copy="${k}">Salin</button>`
      + (k === 'tanggal' && e.extra ? ` <span class="muted">atau</span> <b>${esc(e.extra)}</b> <button class="small" data-copy-text="${esc(e.extra)}">Salin</button>` : '');
    el(`[data-items="${k}"]`).innerHTML = renderGroupedItems(e.items);
    if (k === 'paspor' || k === 'pasporBerlaku') inp(k).disabled = !wna();
  }

  function renderNameInfo() {
    const box = el('[data-nameinfo]');
    box.hidden = !nm || ignore.ktp;
    if (box.hidden || !nm) return;
    const ktpLine = `<div><span class="muted">Nama di KTP:</span> <b>${esc(nm.ktp)}</b></div>`;
    if (!nm.found) {
      box.innerHTML = ktpLine + (ij && !ignore.ijazah
        ? '<div>Nama ini <b>tidak ditemukan</b> di ijazah. Isian memakai nama KTP; cocokkan huruf demi huruf dengan ijazah S1.</div>'
        : '<div class="muted">Unggah ijazah S1 di Langkah 1 supaya nama ini dicari dan dicocokkan di ijazah.</div>');
      return;
    }
    const diff = nm.same ? '<div class="ok">Sama dengan KTP, huruf demi huruf.</div>'
      : `<div><span class="muted">Tulisan di KTP dibanding ijazah:</span> ${esc(describeDiff(nm.found.value, nm.ktp).join('; '))}. Periksa potongan ijazah di bawah: jika ijazah memang tertulis begitu, ikuti ijazah.</div>`;
    box.innerHTML = `${ktpLine}
      <div><span class="muted">Ditemukan di ijazah (acuan):</span> <b>${esc(nm.found.value)}</b> <span class="muted">· kemiripan huruf ${Math.round(nm.sim * 100)}%</span></div>
      <div><span class="muted">Format di ijazah:</span> ${esc(nm.format.join('; '))}.</div>
      ${diff}`;
  }

  // ---------- cek silang ----------
  function sources(): Sources {
    // Jika KTP terbaca, nama ijazah = teks ijazah yang cocok dengan nama KTP (bukan tebakan tata letak).
    const ijNama = nm && !ignore.ktp ? nm.found?.value : ij?.nama[0]?.value;
    const ijS = ij && !ignore.ijazah ? { nama: ijNama, tempat: ij.tempat[0]?.value, tanggal: ij.tanggal[0]?.value ?? null } : {};
    const ktS = kt && !ignore.ktp ? { nama: kt.nama?.value, tempat: kt.tempat?.value, tanggal: kt.tanggal?.value ?? null, nik: kt.nik?.value } : {};
    return { ijazah: ijS, ktp: ktS };
  }
  const diffHtml = (ref: string, other: string) => charDiff(ref, other).map((o) =>
    o.op === 'same' ? esc(o.text) : o.op === 'del' ? `<del title="hilang">${esc(o.text.replace(/ /g, '␣'))}</del>` : `<ins title="tambahan">${esc(o.text.replace(/ /g, '␣'))}</ins>`).join('');
  let silangItems: CheckItem[] = [];

  function renderSilang() {
    const s = sources();
    const fin = { nama: evalField('nama').value, tempat: evalField('tempat').value, tanggal: birth() };
    silangItems = (ij || kt) ? crossCheck(s, fin, hasNameDoc) : [];
    if (!ij && !kt) { el('#silang').innerHTML = '<p class="muted">Muncul setelah ijazah dan KTP terbaca.</p>'; return; }
    const clean = { nama: (v?: string) => (v ? cleanName(v).value : ''), tempat: (v?: string) => (v ? cleanPlace(v).value : '') };
    const row = (label: string, ijv: string, ktv: string, finv: string, perChar = true) => {
      const ref = ijv || ktv;
      // Tanggal tidak dibandingkan per huruf ("Maret" vs "Mei" jadi membingungkan); seluruh sel ditandai.
      const cell = (v: string) => !v ? '–' : !ref ? esc(v) : perChar ? diffHtml(ref, v) : v === ref ? esc(v) : `<mark>${esc(v)}</mark>`;
      return `<tr><th scope="row">${label}</th><td>${esc(ijv || '–')}</td><td>${cell(ktv)}</td><td>${cell(finv)}</td></tr>`;
    };
    el('#silang').innerHTML = `
      <div class="tablewrap"><table class="xc">
        <thead><tr><th></th><th>Ijazah S1 (acuan)</th><th>KTP</th><th>Isianmu</th></tr></thead>
        <tbody>
          ${row('Nama', clean.nama(s.ijazah.nama), clean.nama(s.ktp.nama), fin.nama)}
          ${row('Tempat lahir', clean.tempat(s.ijazah.tempat), clean.tempat(s.ktp.tempat), fin.tempat)}
          ${row('Tanggal lahir', s.ijazah.tanggal ? fmtLong(s.ijazah.tanggal) : '', s.ktp.tanggal ? fmtLong(s.ktp.tanggal) : '', fin.tanggal ? fmtLong(fin.tanggal) : '', false)}
        </tbody>
      </table></div>
      <p class="muted">Huruf <del>dicoret</del> = hilang dibanding ijazah; <ins>bergaris bawah</ins> = tambahan; ␣ = spasi.</p>
      <div class="row">
        ${ij ? `<button class="small" data-ignore="ijazah">${ignore.ijazah ? 'Pakai lagi hasil baca ijazah' : 'Abaikan hasil baca ijazah (salah baca)'}</button>` : ''}
        ${kt ? `<button class="small" data-ignore="ktp">${ignore.ktp ? 'Pakai lagi hasil baca KTP' : 'Abaikan hasil baca KTP (salah baca)'}</button>` : ''}
      </div>
      ${renderGroupedItems(silangItems)}`;
  }

  // ---------- laporan ke ringkasan ----------
  function report() {
    const items = ROWS.flatMap((r) => evalField(r.key).items).filter((i) => i.status !== 'cek');
    const missing = ROWS.filter((r) => required(r.key) && !evalField(r.key).value).map((r) => r.label);
    store.set('biodata', { title: 'Biodata', anchor: 'langkah-2', items: [...items, ...silangItems], missing, manual });
    for (const r of ROWS) inp(r.key).toggleAttribute('data-missing', required(r.key) && !evalField(r.key).value);
    out.setOwner(evalField('nama').value);
  }

  function renderAll() {
    for (const r of ROWS) renderField(r.key);
    renderSilang();
    report();
  }

  // ---------- isi otomatis dari OCR ----------
  function fill(k: Key, e: Extracted | undefined, from: 'ijazah' | 'ktp', candidates: Extracted[] = []) {
    const fd = f[k];
    if (!e || (fd.src === 'diketik' && fd.raw)) return; // jangan menimpa yang diketik pengguna
    fd.raw = e.value; fd.src = from; fd.conf = e.conf; fd.bbox = e.bbox; fd.from = from; fd.candidates = candidates; fd.review = !!e.review;
    inp(k).value = e.value;
  }
  function applyOcr() {
    const ijOk = ij && !ignore.ijazah, ktOk = kt && !ignore.ktp;
    // Nama: dibaca dari KTP (berlabel "Nama"), lalu dicari di ijazah S1; teks ijazah yang cocok menjadi acuan.
    nm = ktOk && kt!.nama?.value ? findNameInIjazah(kt!.nama.value, ijOk && ijLines ? ijLines : []) : null;
    if (nm?.found) fill('nama', nm.found, 'ijazah');
    else if (nm) fill('nama', kt!.nama, 'ktp');
    else if (ijOk && ij!.nama[0]) fill('nama', ij!.nama[0], 'ijazah', ij!.nama);
    // Tempat dan tanggal: acuan ijazah S1; KTP sebagai cadangan.
    if (ijOk && ij!.tempat[0]) fill('tempat', ij!.tempat[0], 'ijazah', ij!.tempat); else if (ktOk) fill('tempat', kt!.tempat, 'ktp');
    const t = ijOk && ij!.tanggal[0] ? { e: ij!.tanggal[0], from: 'ijazah' as const } : ktOk && kt!.tanggal ? { e: kt!.tanggal, from: 'ktp' as const } : null;
    if (t) fill('tanggal', { value: toIso(t.e.value), conf: t.e.conf, bbox: t.e.bbox }, t.from);
    if (ktOk) {
      fill('nik', kt!.nik, 'ktp');
      fill('alamat', kt!.alamat, 'ktp');
      if (kt!.kewarganegaraan && f.wn.src !== 'diketik') { f.wn.raw = kt!.kewarganegaraan.value; f.wn.src = 'ktp'; f.wn.conf = kt!.kewarganegaraan.conf; inp('wn').value = f.wn.raw; }
    }
    renderAll();
  }

  bus.on('ocr', ({ kind, page, image, ktp }) => {
    if (kind !== 'ijazah' && kind !== 'ktp') return;
    if (image) images[kind] = image; else delete images[kind];
    if (kind === 'ijazah') { ij = page ? parseIjazah(page.lines) : null; ijLines = page ? page.lines : null; }
    else kt = page ? ktp ?? parseKtp(page.lines, page.width) : null;
    const read = [ij ? 'ijazah' : '', kt ? 'KTP' : ''].filter(Boolean);
    el('#bioOcr').textContent = read.length ? `Terisi otomatis dari ${read.join(' dan ')}. Periksa isian bertanda "cek ulang".` : 'Unggah ijazah dan KTP di Langkah 1 supaya isian terisi otomatis.';
    applyOcr();
  });
  bus.on('doc', ({ kind, ready }) => { if (kind === 'perubahanNama') { hasNameDoc = ready; renderSilang(); report(); } });

  // ---------- interaksi ----------
  root.querySelector('#langkah-2')!.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    const k = t.dataset.k as Key | undefined;
    if (!k) return;
    f[k].raw = t.value; f[k].src = 'diketik'; f[k].conf = null; f[k].bbox = null; f[k].review = false;
    renderField(k);
    if (k === 'tanggal') renderField('nik');
    if (k === 'kodepos') renderField('alamat');
    if (k === 'wn') { renderField('paspor'); renderField('pasporBerlaku'); }
    renderSilang();
    report();
  });
  root.querySelector('#langkah-2')!.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.check) { manual[0].done = t.checked; report(); }
  });
  const copy = async (s: string) => {
    try { await navigator.clipboard.writeText(s); toast('Disalin'); }
    catch { toast('Tidak bisa menyalin otomatis; tekan dan tahan teksnya untuk menyalin'); }
  };
  root.querySelector('#langkah-2')!.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    if (b.dataset.copy) { copy(evalField(b.dataset.copy as Key).value); return; }
    if (b.dataset.copyText !== undefined) { copy(b.dataset.copyText); return; }
    if (b.dataset.pick) {
      const k = b.dataset.pick as Key;
      const c = f[k].candidates.find((x) => x.value === b.dataset.v);
      if (c) { f[k].raw = c.value; f[k].conf = c.conf; f[k].bbox = c.bbox; inp(k).value = c.value; renderField(k); renderSilang(); report(); }
      return;
    }
    if (b.dataset.ignore) {
      const s = b.dataset.ignore as 'ijazah' | 'ktp';
      ignore[s] = !ignore[s];
      applyOcr();
    }
  });

  const card = () => {
    const lines = ROWS.filter((r) => r.key !== 'kodepos').map((r) => `${r.no}. ${r.label}: ${evalField(r.key).value || '(belum diisi)'}`);
    lines.push(`12. Judul tugas akhir (Indonesia): ${JUDUL_TA}`, `13. Judul tugas akhir (Inggris): ${JUDUL_TA}`);
    return `KARTU DATA PENDAFTARAN PELANTIKAN\n(urutan sesuai formulir SIMASTER)\n\n${lines.join('\n')}\n`;
  };
  el('#cpAll').addEventListener('click', () => copy(card()));
  el('#dlCard').addEventListener('click', () => { saveBlob(`kartu_data_${(evalField('nama').value || 'pelantikan').toLowerCase().replace(/[^a-z0-9]+/g, '_')}.txt`, card()); toast('Kartu data diunduh'); });

  renderAll();
}
