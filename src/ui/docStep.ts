import { rules } from '../rules';
import { docChecks, fmtBytes, type DocOutcome } from '../docs/checks';
import { DocEngine } from '../docs/client';
import { loadFile, type LoadedFile } from '../docs/load';
import { DOC_KINDS, type DocKind } from '../docs/plan';
import { renderPage, type PageJob, type Rotation } from '../docs/render';
import type { CheckItem } from '../core/result';
import { classify } from '../ocr/classify';
import { recognize, warmupOcr } from '../ocr/engine';
import { readKtp } from '../ocr/ktpRead';
import { bus } from './bus';
import { openCrop } from './cropDialog';
import { esc, renderChecklist, renderGroupedItems, toast } from './dom';
import { out } from './outputs';
import { store } from './store';

const D = rules.documents;
const ACCEPT = 'application/pdf,.pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif';

interface Page extends PageJob { key: number }
interface DocState {
  files: Pick<LoadedFile, 'name' | 'type' | 'bytes'>[];
  pages: Page[];
  /** PDF asli jika masukannya tepat satu PDF; dipakai apa adanya bila tidak diubah dan sudah ≤ batas. */
  originalPdf: Uint8Array | null;
  edited: boolean;
  outcome: DocOutcome | null;
  blob: Blob | null;
  busy: boolean;
  run: number;
  /** Hasil klasifikasi OCR (ijazah/KTP/SKL). */
  ocrItems: CheckItem[];
  ocrBusy: boolean;
}

/** Dokumen yang dibaca OCR: klasifikasi jenis, dan ijazah/KTP untuk isi otomatis biodata. */
const OCR_KINDS = new Set<DocKind>(['ijazah', 'ktp', 'skl']);

let pageKey = 0;

export function mountDocStep(root: HTMLElement) {
  root.insertAdjacentHTML('beforeend', `
<section class="step" id="langkah-1" aria-labelledby="h-berkas">
  <h2 id="h-berkas">Langkah 1 · Unggah berkas</h2>
  <p class="lead">Masukkan berkas apa adanya: PDF, foto dari HP (JPG, PNG, WEBP, HEIC), atau beberapa foto untuk satu dokumen. Alat mengubahnya menjadi PDF di bawah 2 MB tanpa membuat tulisan sulit dibaca, lalu kamu tinggal mengunduhnya.</p>
  <div class="row"><button id="dlAll" class="primary" disabled>Unduh semua (.zip)</button><span class="muted" id="dlAllInfo"></span></div>
  <div class="docs" id="docs"></div>
</section>`);

  const engine = new DocEngine();
  const states = new Map<DocKind, DocState>();
  const grid = document.getElementById('docs')!;

  for (const kind of DOC_KINDS) {
    const it = D.items[kind];
    states.set(kind, { files: [], pages: [], originalPdf: null, edited: false, outcome: null, blob: null, busy: false, run: 0, ocrItems: [], ocrBusy: false });
    grid.insertAdjacentHTML('beforeend', `
<article class="doc" id="doc-${kind}" aria-labelledby="h-${kind}">
  <h3 id="h-${kind}">${esc(it.label)}${it.required ? '' : ' <small class="muted">(opsional)</small>'}</h3>
  <p class="muted">${esc(it.hint)}</p>
  <label class="drop">Pilih atau seret berkas
    <small>Boleh beberapa file; urutan bisa diubah</small>
    <input type="file" multiple accept="${ACCEPT}" data-in="${kind}">
  </label>
  <div class="pages" data-pages="${kind}"></div>
  <p class="status" data-status="${kind}" aria-live="polite"></p>
  <div data-res="${kind}"></div>
  <div class="row" data-actions="${kind}" hidden>
    <button class="primary" data-dl="${kind}">Unduh PDF</button>
    <button data-view="${kind}">Lihat</button>
    <button data-clear="${kind}">Hapus berkas</button>
  </div>
  <details class="manual" data-manual="${kind}" ${it.required ? 'open' : ''}>
    <summary>Cek sendiri</summary>
    <div class="checks" data-checks="${kind}">${renderChecklist(`doc-${kind}`, it.checklist)}</div>
  </details>
</article>`);
  }

  const q = <T extends HTMLElement>(sel: string) => grid.querySelector<T>(sel)!;
  const manual = new Map<DocKind, { key: string; label: string; done: boolean }[]>(
    DOC_KINDS.map((k) => [k, D.items[k].checklist.map((label, i) => ({ key: `doc-${k}-${i}`, label, done: false }))]));

  const report = (kind: DocKind) => {
    const s = states.get(kind)!, it = D.items[kind];
    const used = it.required || s.pages.length > 0;
    store.set(`doc-${kind}`, {
      title: it.label,
      anchor: `doc-${kind}`,
      items: s.outcome && !s.busy ? [...docChecks(kind, s.outcome, D), ...s.ocrItems] : [],
      missing: it.required && !s.blob ? [it.label] : [],
      manual: used ? manual.get(kind)! : [],
    });
    grid.querySelector(`input[data-in="${kind}"]`)?.toggleAttribute('data-missing', it.required && !s.blob);
    // Centang dokumen opsional yang tidak dipakai tidak dihitung, jadi juga dilewati saat menggulir.
    grid.querySelector(`[data-checks="${kind}"]`)?.toggleAttribute('data-off', !used);
  };
  DOC_KINDS.forEach(report);

  const setStatus = (kind: DocKind, html: string) => { q(`[data-status="${kind}"]`).innerHTML = html; };

  function renderPages(kind: DocKind) {
    const s = states.get(kind)!;
    const box = q(`[data-pages="${kind}"]`);
    box.innerHTML = s.pages.map((p, i) => `
      <figure class="pg" data-key="${p.key}">
        <canvas aria-label="Halaman ${i + 1}"></canvas>
        <figcaption>Hal. ${i + 1}${p.crop ? ' · dipotong' : ''}</figcaption>
        <div class="pgbtn">
          <button data-op="rotL" aria-label="Putar ke kiri halaman ${i + 1}" title="Putar ke kiri">↺</button>
          <button data-op="rotR" aria-label="Putar ke kanan halaman ${i + 1}" title="Putar ke kanan">↻</button>
          <button data-op="crop" aria-label="Potong halaman ${i + 1}" title="Potong">✂</button>
          <button data-op="up" aria-label="Pindahkan halaman ${i + 1} ke depan" title="Ke depan" ${i ? '' : 'disabled'}>◀</button>
          <button data-op="down" aria-label="Pindahkan halaman ${i + 1} ke belakang" title="Ke belakang" ${i < s.pages.length - 1 ? '' : 'disabled'}>▶</button>
          <button data-op="del" aria-label="Hapus halaman ${i + 1}" title="Hapus halaman">✕</button>
        </div>
      </figure>`).join('');
    box.querySelectorAll<HTMLElement>('figure').forEach((fig, i) => {
      const cv = fig.querySelector('canvas')!;
      const r = renderPage(s.pages[i], 240);
      cv.width = r.width; cv.height = r.height;
      cv.getContext('2d')!.drawImage(r as CanvasImageSource, 0, 0);
    });
  }

  async function convert(kind: DocKind) {
    const s = states.get(kind)!, it = D.items[kind];
    const run = ++s.run;
    s.busy = true;
    q(`[data-actions="${kind}"]`).hidden = true;
    q(`[data-res="${kind}"]`).innerHTML = '';
    report(kind);
    if (!s.pages.length) {
      s.busy = false; s.outcome = null; s.blob = null; s.ocrItems = [];
      setStatus(kind, '');
      out.set(kind, null);
      bus.emit('doc', { kind, ready: false });
      if (OCR_KINDS.has(kind)) bus.emit('ocr', { kind, page: null, image: null });
      report(kind);
      return;
    }
    const inputBytes = s.files.reduce((a, f) => a + f.bytes, 0);
    const kinds = [...new Set(s.files.map((f) => (f.type === 'pdf' ? 'PDF' : f.type === 'heic' ? 'HEIC' : 'gambar')))];
    const inputDesc = `${s.files.length} file (${kinds.join(', ')})`.replace(/^1 file \((PDF|HEIC|gambar)\)$/, '1 file $1');
    try {
      let outcome: DocOutcome;
      let bytes: Uint8Array;
      if (s.originalPdf && !s.edited && s.originalPdf.length <= it.maxBytes) {
        bytes = s.originalPdf;
        outcome = { bytes: bytes.length, pages: s.pages.length, passthrough: true, inputBytes, inputDesc: inputDesc.replace('1 file PDF', 'PDF'), fit: null };
      } else {
        setStatus(kind, '<span class="spin"></span>Mengubah ke PDF dan mengompres…');
        const fit = await engine.convert(kind, s.pages.map(({ bitmap, rotation, crop, inches }) => ({ bitmap, rotation, crop, inches })),
          (n, total) => { if (run === s.run) setStatus(kind, `<span class="spin"></span>Mengompres… percobaan ${n} dari paling banyak ${total}`); });
        bytes = fit.pdf;
        outcome = { bytes: bytes.length, pages: s.pages.length, passthrough: false, inputBytes, inputDesc: inputDesc.replace('1 file PDF', 'PDF'), fit };
      }
      if (run !== s.run) return; // sudah ada perubahan baru
      s.outcome = outcome;
      s.blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
      out.set(kind, { base: it.fileName, ext: 'pdf', blob: s.blob, order: DOC_KINDS.indexOf(kind) + 1 });
      setStatus(kind, esc(`${fmtBytes(inputBytes)} → ${fmtBytes(outcome.bytes)} · PDF · ${outcome.pages} halaman`));
      renderRes(kind);
      q(`[data-actions="${kind}"]`).hidden = false;
      bus.emit('doc', { kind, ready: true });
      if (OCR_KINDS.has(kind)) void runOcr(kind, run);
    } catch (e) {
      if (run !== s.run) return;
      s.outcome = null; s.blob = null;
      out.set(kind, null);
      setStatus(kind, esc(`Gagal mengonversi. ${e instanceof Error ? e.message : e}`));
    } finally {
      if (run === s.run) { s.busy = false; report(kind); }
    }
  }

  function renderRes(kind: DocKind) {
    const s = states.get(kind)!;
    if (!s.outcome) return;
    const ocrNote = s.ocrBusy ? [{ id: 'jenis', status: 'cek' as const, title: 'Membaca tulisan untuk memeriksa jenis dokumen…' }] : s.ocrItems;
    q(`[data-res="${kind}"]`).innerHTML = renderGroupedItems([...docChecks(kind, s.outcome, D), ...ocrNote]);
  }

  /** OCR halaman pertama: klasifikasi jenis (peringatan) dan kirim hasil ke langkah biodata. */
  async function runOcr(kind: DocKind, run: number) {
    const s = states.get(kind)!;
    if (!s.pages.length) return;
    s.ocrBusy = true; s.ocrItems = [];
    renderRes(kind);
    try {
      const image = renderPage(s.pages[0], rules.ocr.renderLongSide);
      const page = await recognize(image);
      if (run !== s.run) return;
      s.ocrItems = classify(kind as 'ijazah' | 'ktp' | 'skl', page);
      // KTP: baca ulang area NIK, RT/RW, dan alamat (pass kedua); gagal → hasil pass pertama, ditandai cek ulang.
      const ktp = kind === 'ktp' ? (await readKtp(image, page)).data : undefined;
      if (run !== s.run) return;
      bus.emit('ocr', { kind, page, image, ktp });
    } catch (e) {
      if (run !== s.run) return;
      s.ocrItems = [{ id: 'jenis', status: 'cek', title: 'Tulisan belum bisa dibaca otomatis', detail: e instanceof Error ? e.message : String(e) }];
    } finally {
      if (run === s.run) { s.ocrBusy = false; renderRes(kind); report(kind); }
    }
  }

  const timers = new Map<DocKind, number>();
  const reconvert = (kind: DocKind) => {
    clearTimeout(timers.get(kind));
    timers.set(kind, window.setTimeout(() => convert(kind), 250));
  };

  async function addFiles(kind: DocKind, files: File[]) {
    const s = states.get(kind)!;
    // Muat OCR (~8 MB aset sendiri) baru saat dokumen pertama masuk, bukan saat halaman dibuka.
    if (OCR_KINDS.has(kind)) warmupOcr();
    setStatus(kind, '<span class="spin"></span>Membuka berkas…');
    const errors: string[] = [];
    for (const f of files) {
      try {
        const lf = await loadFile(f);
        s.files.push({ name: lf.name, type: lf.type, bytes: lf.bytes });
        s.pages.push(...lf.pages.map((p) => ({ ...p, key: ++pageKey })));
        s.originalPdf = s.files.length === 1 && lf.originalPdf ? lf.originalPdf : null;
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
    }
    if (s.files.length > 1) s.originalPdf = null;
    renderPages(kind);
    if (errors.length) toast(errors[0]);
    await convert(kind);
    if (errors.length) setStatus(kind, esc(errors.join(' ')));
  }

  grid.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    const kind = t.dataset.in as DocKind | undefined;
    if (kind && t.files?.length) { addFiles(kind, [...t.files]); t.value = ''; return; }
    const ck = t.dataset.check;
    if (ck) {
      for (const [k, list] of manual) { const m = list.find((x) => x.key === ck); if (m) { m.done = t.checked; report(k); } }
    }
  });
  grid.addEventListener('dragover', (e) => { const d = (e.target as HTMLElement).closest('.drop'); if (d) { e.preventDefault(); d.classList.add('over'); } });
  grid.addEventListener('dragleave', (e) => (e.target as HTMLElement).closest('.drop')?.classList.remove('over'));
  grid.addEventListener('drop', (e) => {
    const d = (e.target as HTMLElement).closest('.drop');
    if (!d) return;
    e.preventDefault(); d.classList.remove('over');
    const kind = d.querySelector<HTMLInputElement>('input[data-in]')?.dataset.in as DocKind;
    if (kind && e.dataTransfer?.files.length) addFiles(kind, [...e.dataTransfer.files]);
  });

  grid.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    const card = b.closest('article.doc') as HTMLElement;
    const kind = card.id.replace('doc-', '') as DocKind;
    const s = states.get(kind)!;
    if (b.dataset.dl) { out.download(kind); return; }
    if (b.dataset.view && s.blob) { window.open(URL.createObjectURL(s.blob), '_blank', 'noopener'); return; }
    if (b.dataset.clear) {
      s.pages.forEach((p) => p.bitmap.close());
      Object.assign(s, { files: [], pages: [], originalPdf: null, edited: false });
      renderPages(kind); reconvert(kind); return;
    }
    const op = b.dataset.op;
    if (!op) return;
    const key = Number(b.closest('figure')!.dataset.key);
    const i = s.pages.findIndex((p) => p.key === key);
    if (i < 0) return;
    const p = s.pages[i];
    if (op === 'rotL' || op === 'rotR') { p.rotation = (((p.rotation + (op === 'rotR' ? 90 : 270)) % 360) as Rotation); p.crop = null; }
    else if (op === 'crop') { const r = await openCrop(p); if (r === undefined) return; p.crop = r; }
    else if (op === 'up' && i > 0) [s.pages[i - 1], s.pages[i]] = [s.pages[i], s.pages[i - 1]];
    else if (op === 'down' && i < s.pages.length - 1) [s.pages[i + 1], s.pages[i]] = [s.pages[i], s.pages[i + 1]];
    else if (op === 'del') { p.bitmap.close(); s.pages.splice(i, 1); }
    s.edited = true;
    renderPages(kind);
    reconvert(kind);
  });

  const dlAll = document.getElementById('dlAll') as HTMLButtonElement;
  const syncAll = () => {
    const n = out.count();
    dlAll.disabled = !n;
    document.getElementById('dlAllInfo')!.textContent = n ? `${n} berkas siap: dokumen dan foto` : 'Belum ada berkas yang siap.';
  };
  out.subscribe(syncAll); syncAll();
  dlAll.addEventListener('click', () => out.downloadAll());
}
