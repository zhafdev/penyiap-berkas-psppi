import type { CheckItem } from '../core/result';
import { rules } from '../rules';
import { photoChecks, type AttireProfile } from '../photo/checks';
import { decodeImage, PhotoEngine } from '../photo/client';
import type { PhotoResult } from '../photo/session';
import { $, esc, renderChecklist, renderGroupedItems } from './dom';
import { out } from './outputs';
import { store } from './store';

const R = rules.photo;
const ID = 'foto';
const ANCHOR = 'langkah-1b';

/** Centang manual: hal yang tidak bisa dinilai mesin. */
const MANUAL = [
  'Kedua telinga terlihat (bagi yang tidak berjilbab)',
  'Rambut rapi',
  'Bukan jas almamater; tanpa motif, logo perusahaan, atau bros',
];

const PROFILES: { v: Exclude<AttireProfile, null>; label: string }[] = [
  { v: 'pria', label: 'Pria: kemeja putih, jas hitam, dasi hitam' },
  { v: 'wanita', label: 'Wanita: kemeja putih, blazer hitam' },
  { v: 'jilbab', label: 'Wanita berjilbab: kemeja putih, jas hitam, jilbab hitam' },
];

/** Warna kotak sampel pada garis bantu, per jenis area. */
const PATCH_COLOR: Record<string, string> = { shirt: '#00a2ff', tie: '#ff9f1a', jacket: '#b84dff', hijab: '#ff3366' };

export function mountPhotoStep(root: HTMLElement) {
  root.insertAdjacentHTML('beforeend', `
<section class="step" id="${ANCHOR}" aria-labelledby="h-foto">
  <h2 id="h-foto">Langkah 1b · Foto formal</h2>
  <p class="lead">Masukkan foto apa adanya. Alat mengganti latar yang hampir putih menjadi #FFFFFF, memotong ke rasio 3:4 dengan proporsi wajah 25–30%, lalu menyimpannya sebagai JPG di bawah 2 MB. Wajah dan pakaian tidak diubah; warna pakaian hanya diperiksa.</p>
  <fieldset class="choice" id="profil">
    <legend>Jenis pakaian di foto</legend>
    ${PROFILES.map((p) => `<label><input type="radio" name="profil" value="${p.v}"> <span>${esc(p.label)}</span></label>`).join('')}
  </fieldset>
  <label class="drop" id="fotoDrop">Pilih atau seret foto
    <small>JPG, PNG, atau WEBP</small>
    <input type="file" id="fotoIn" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif">
  </label>
  <p class="status" id="fotoStatus" aria-live="polite"></p>
  <div class="pair" id="fotoPair" hidden>
    <div class="pane"><h4 id="capBefore">Sebelum</h4><canvas id="cvBefore" aria-label="Foto sebelum diproses"></canvas></div>
    <div class="pane"><h4 id="capAfter">Sesudah</h4><canvas id="cvAfter" aria-label="Foto sesudah diproses"></canvas></div>
  </div>
  <div class="row" id="fotoActions" hidden>
    <button class="primary" id="dlFoto">Unduh foto (.jpg)</button>
    <label class="opt"><input type="checkbox" id="guides" checked> Garis bantu</label>
  </div>
  <p class="muted" id="legend" hidden>Garis putus-putus: puncak kepala, dagu, dan tengah foto. Kotak kecil: tempat warna pakaian diambil (biru kemeja, oranye dasi, ungu jas, merah muda jilbab).</p>
  <div id="fotoRes"></div>
  <details id="fotoAdv" hidden>
    <summary>Pengaturan lanjutan</summary>
    <div class="tol">
      <label for="tolIn">Toleransi latar: <b id="tolOut">${R.background.tolerance}</b>. Makin besar, makin banyak abu-abu muda yang dianggap latar.</label>
      <input type="range" id="tolIn" min="${R.background.toleranceMin}" max="${R.background.toleranceMax}" step="1" value="${R.background.tolerance}">
      <div><button class="small" id="reproc">Proses ulang</button></div>
    </div>
  </details>
  <h3>Cek sendiri</h3>
  <p class="muted">Butir berlabel Perhatikan adalah indikasi dari alat; pastikan dengan melihat fotonya. Hal berikut tidak bisa dinilai otomatis.</p>
  <div class="checks" id="fotoChecks">${renderChecklist('foto', MANUAL)}</div>
</section>`);

  const engine = new PhotoEngine();
  // Panaskan model saat bagian foto mendekati layar (bukan saat halaman dibuka), supaya foto pertama
  // tidak menunggu kompilasi shader tetapi HP tidak memuat semua model sekaligus.
  const sec = document.getElementById(ANCHOR)!;
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); engine.warmup(); } }, { rootMargin: '600px 0px' });
    io.observe(sec);
  } else engine.warmup();
  // Memilih file juga memicu pemanasan (jika belum).
  sec.addEventListener('pointerdown', () => engine.warmup(), { once: true });
  let last: PhotoResult | null = null;
  let items: CheckItem[] = [];
  let profile: AttireProfile = null;
  let afterBmp: ImageBitmap | null = null;
  let beforeCanvas: HTMLCanvasElement | null = null;
  let busy = false;
  const manual = MANUAL.map((label, i) => ({ key: `foto-${i}`, label, done: false }));

  const report = () => {
    store.set(ID, {
      title: 'Foto formal',
      anchor: ANCHOR,
      items,
      missing: [...(last?.blob ? [] : ['Foto']), ...(profile ? [] : ['Jenis pakaian'])],
      manual,
    });
    document.getElementById('fotoIn')?.toggleAttribute('data-missing', !last?.blob);
    document.querySelector('#profil input')?.toggleAttribute('data-missing', !profile);
  };
  report();

  $('fotoChecks').addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    const m = manual.find((x) => x.key === t.dataset.check);
    if (m) { m.done = t.checked; report(); }
  });

  $('profil').addEventListener('change', (e) => {
    profile = (e.target as HTMLInputElement).value as AttireProfile;
    if (last) renderResults(); else report();
  });

  const setStatus = (html: string) => { $('fotoStatus').innerHTML = html; };

  function renderResults() {
    if (!last) return;
    items = last.measures && last.exported ? photoChecks(last.measures, last.exported, R, profile) : last.items;
    $('fotoRes').innerHTML = renderGroupedItems(items);
    const bad = items.filter((i) => i.status === 'perbaiki').length;
    const warn = items.filter((i) => i.status === 'perhatikan').length;
    const msg = bad ? `${bad} butir foto perlu diperbaiki.`
      : warn ? `Butir wajib sudah sesuai. Ada ${warn} hal yang perlu kamu perhatikan.`
      : 'Foto siap unggah sesuai panduan untuk butir yang dinilai otomatis.';
    setStatus(`${esc(msg)} <span class="muted">(${(last.timings.totalMs / 1000).toFixed(1).replace('.', ',')} detik)</span>`);
    draw();
    report();
  }

  async function show(res: PhotoResult) {
    last = res;
    out.set('foto', res.blob ? { base: 'foto_formal', ext: R.extension, blob: res.blob, order: 0 } : null);
    afterBmp?.close();
    afterBmp = res.blob ? await createImageBitmap(res.blob) : null;
    $('fotoPair').hidden = false;
    $('fotoActions').hidden = !res.blob;
    $('fotoAdv').hidden = !res.blob;
    $('legend').hidden = !res.blob;
    if (res.measures && res.exported) {
      $('capAfter').textContent = `Sesudah · ${R.output.w}×${R.output.h} px (3:4) · ${Math.round(res.exported.bytes / 1024)} KB`;
      $('capBefore').textContent = `Sebelum · ${res.measures.origW}×${res.measures.origH} px · wajah ${(res.measures.ratioBefore * 100).toFixed(0)}% tinggi foto`;
    } else {
      $('capAfter').textContent = 'Sesudah · belum bisa diproses';
    }
    renderResults();
  }

  function draw() {
    const guides = ($('guides') as HTMLInputElement).checked;
    const cb = $('cvBefore') as HTMLCanvasElement;
    if (beforeCanvas) {
      cb.width = beforeCanvas.width; cb.height = beforeCanvas.height;
      const x = cb.getContext('2d')!;
      x.drawImage(beforeCanvas, 0, 0);
      const f = last?.faces[0];
      if (guides && f && last) {
        const k = cb.width / last.srcW;
        x.strokeStyle = '#ff3366'; x.lineWidth = 2;
        x.strokeRect(f.box.x * k, f.box.y * k, f.box.w * k, f.box.h * k);
      }
    }
    const ca = $('cvAfter') as HTMLCanvasElement;
    if (!afterBmp || !last?.geo) { ca.width = 1; ca.height = 1; return; }
    ca.width = 450; ca.height = 600;
    const x = ca.getContext('2d')!;
    x.drawImage(afterBmp, 0, 0, ca.width, ca.height);
    if (!guides) return;
    const g = last.geo, k = ca.width / g.outW;
    // landmark
    x.fillStyle = 'rgba(0,168,107,.9)';
    for (const p of g.landmarks) { x.beginPath(); x.arc(p.x * k, p.y * k, 1.6, 0, 7); x.fill(); }
    // area sampel pakaian
    const a = last.measures?.attire;
    if (a) {
      x.lineWidth = 2;
      for (const [name, p] of Object.entries(a)) {
        if (!p) continue;
        const kind = name.startsWith('shirt') ? 'shirt' : name.startsWith('tie') ? 'tie' : name.startsWith('jacket') ? 'jacket' : 'hijab';
        if ((kind === 'tie' && profile !== 'pria') || (kind === 'hijab' && profile !== 'jilbab')) continue;
        x.strokeStyle = PATCH_COLOR[kind];
        x.strokeRect(p.rect.x * k, p.rect.y * k, p.rect.w * k, p.rect.h * k);
      }
    }
    x.setLineDash([6, 5]); x.strokeStyle = '#ff3366'; x.lineWidth = 2;
    const line = (y: number, full: boolean) => {
      x.beginPath();
      x.moveTo(full ? 0 : g.face.x * k - 30, y);
      x.lineTo(full ? ca.width : (g.face.x + g.face.w) * k + 30, y);
      x.stroke();
    };
    line(g.headTop * k, false);
    line(g.chin * k, false);
    line(ca.height / 2, true);
    x.beginPath(); x.moveTo(ca.width / 2, 0); x.lineTo(ca.width / 2, ca.height); x.stroke();
    x.setLineDash([]);
    x.font = '600 12px system-ui, sans-serif'; x.fillStyle = '#ff3366';
    x.fillText(`kepala–dagu ${(((g.chin - g.headTop) / g.outH) * 100).toFixed(1)}%`, 6, g.headTop * k - 6 > 12 ? g.headTop * k - 6 : 14);
  }

  async function handle(file: File) {
    if (busy) return;
    busy = true;
    setStatus('<span class="spin"></span>Membuka foto…');
    $('fotoRes').innerHTML = '';
    try {
      const bmp = await decodeImage(file);
      const k = Math.min(1, 600 / bmp.height);
      beforeCanvas = document.createElement('canvas');
      beforeCanvas.width = Math.round(bmp.width * k); beforeCanvas.height = Math.round(bmp.height * k);
      beforeCanvas.getContext('2d')!.drawImage(bmp, 0, 0, beforeCanvas.width, beforeCanvas.height);
      setStatus('<span class="spin"></span>Mendeteksi wajah, merapikan latar, dan memeriksa pakaian…');
      await show(await engine.process(bmp, +($('tolIn') as HTMLInputElement).value));
    } catch (e) {
      last = null; items = [];
      setStatus(esc(`Foto gagal diproses. ${e instanceof Error ? e.message : e}`));
      report();
    } finally {
      busy = false;
    }
  }

  $('fotoIn').addEventListener('change', (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) handle(f);
  });
  const drop = $('fotoDrop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault(); drop.classList.remove('over');
    const f = e.dataTransfer?.files?.[0];
    if (f) handle(f);
  });
  $('tolIn').addEventListener('input', (e) => { $('tolOut').textContent = (e.target as HTMLInputElement).value; });
  $('reproc').addEventListener('click', async () => {
    if (busy || !last) return;
    busy = true;
    setStatus('<span class="spin"></span>Memproses ulang…');
    try { await show(await engine.rerun(+($('tolIn') as HTMLInputElement).value)); }
    catch (e) { setStatus(esc(`Gagal memproses ulang. ${e instanceof Error ? e.message : e}`)); }
    finally { busy = false; }
  });
  $('guides').addEventListener('change', draw);
  $('dlFoto').addEventListener('click', () => {
    out.download('foto');
  });
}
