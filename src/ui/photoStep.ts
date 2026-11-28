import { rules } from '../rules';
import { decodeImage, PhotoEngine } from '../photo/client';
import type { PhotoResult } from '../photo/session';
import { $, esc, renderChecklist, renderItems, saveBlob, toast } from './dom';
import { store } from './store';

const R = rules.photo;
const ID = 'foto';
const ANCHOR = 'langkah-1b';

/** Centang manual: hal yang belum dinilai mesin pada tahap ini. */
const MANUAL = [
  'Kemeja putih polos',
  'Pria: jas hitam polos dan dasi hitam polos. Wanita: blazer hitam polos. Berjilbab: jas hitam dan jilbab hitam',
  'Bukan jas almamater; tanpa motif, logo, atau bros',
  'Kedua telinga terlihat (bagi yang tidak berjilbab)',
  'Rambut rapi',
  'Tidak tersenyum sampai gigi terlihat; tanpa kacamata hitam, masker, atau cadar',
  'Badan dan kepala tegak menghadap depan',
  'Foto asli dari kamera atau studio, bukan hasil scan atau foto ulang dari layar',
];

export function mountPhotoStep(root: HTMLElement) {
  root.insertAdjacentHTML('beforeend', `
<section class="step" id="${ANCHOR}" aria-labelledby="h-foto">
  <h2 id="h-foto">Foto formal</h2>
  <p class="lead">Masukkan foto apa adanya. Alat mengganti latar yang hampir putih menjadi #FFFFFF, memotong ke rasio 3:4 dengan proporsi wajah 25–30%, lalu menyimpannya sebagai JPG di bawah 2 MB. Wajah dan pakaian tidak diubah.</p>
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
  <ul class="res" id="fotoRes"></ul>
  <details id="fotoAdv" hidden>
    <summary>Pengaturan lanjutan</summary>
    <div class="tol">
      <label for="tolIn">Toleransi latar: <b id="tolOut">${R.background.tolerance}</b>. Makin besar, makin banyak abu-abu muda yang dianggap latar.</label>
      <input type="range" id="tolIn" min="${R.background.toleranceMin}" max="${R.background.toleranceMax}" step="1" value="${R.background.tolerance}">
      <div><button class="small" id="reproc">Proses ulang</button></div>
    </div>
  </details>
  <h3>Cek sendiri</h3>
  <p class="muted">Hal berikut belum bisa dinilai otomatis. Centang jika sudah sesuai.</p>
  <div class="checks" id="fotoChecks">${renderChecklist('foto', MANUAL)}</div>
</section>`);

  const engine = new PhotoEngine();
  let last: PhotoResult | null = null;
  let afterBmp: ImageBitmap | null = null;
  let beforeCanvas: HTMLCanvasElement | null = null;
  let busy = false;
  const manual = MANUAL.map((label, i) => ({ key: `foto-${i}`, label, done: false }));

  const report = () => store.set(ID, {
    anchor: ANCHOR,
    items: last ? last.items : [],
    missing: last?.blob ? [] : ['Foto'],
    manual,
  });
  report();

  $('fotoChecks').addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    const m = manual.find((x) => x.key === t.dataset.check);
    if (m) { m.done = t.checked; report(); }
  });

  const setStatus = (html: string) => { $('fotoStatus').innerHTML = html; };

  async function show(res: PhotoResult) {
    last = res;
    afterBmp?.close();
    afterBmp = res.blob ? await createImageBitmap(res.blob) : null;
    $('fotoPair').hidden = false;
    $('fotoActions').hidden = !res.blob;
    $('fotoAdv').hidden = !res.blob;
    $('fotoRes').innerHTML = renderItems(res.items);
    const bad = res.items.filter((i) => i.status === 'perbaiki').length;
    setStatus(esc(bad ? `${bad} butir foto perlu diperbaiki.` : 'Foto siap unggah sesuai panduan untuk butir yang dinilai otomatis. Lanjutkan dengan cek sendiri di bawah.')
      + ` <span class="muted">(${(res.timings.totalMs / 1000).toFixed(1).replace('.', ',')} detik)</span>`);
    if (res.measures && res.exported) {
      $('capAfter').textContent = `Sesudah · ${R.output.w}×${R.output.h} px (3:4) · ${Math.round(res.exported.bytes / 1024)} KB`;
      $('capBefore').textContent = `Sebelum · ${res.measures.origW}×${res.measures.origH} px · wajah ${(res.measures.ratioBefore * 100).toFixed(0)}% tinggi foto`;
    } else {
      $('capAfter').textContent = 'Sesudah · belum bisa diproses';
    }
    draw();
    report();
  }

  function draw() {
    const guides = ($('guides') as HTMLInputElement).checked;
    // Sebelum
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
    // Sesudah
    const ca = $('cvAfter') as HTMLCanvasElement;
    if (!afterBmp || !last?.geo) { ca.width = 1; ca.height = 1; return; }
    ca.width = 450; ca.height = 600;
    const x = ca.getContext('2d')!;
    x.drawImage(afterBmp, 0, 0, ca.width, ca.height);
    if (!guides) return;
    const g = last.geo, k = ca.width / g.outW;
    x.strokeStyle = '#00a86b'; x.lineWidth = 2;
    x.strokeRect(g.face.x * k, g.face.y * k, g.face.w * k, g.face.h * k);
    x.setLineDash([6, 5]); x.strokeStyle = '#ff3366';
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
      setStatus('<span class="spin"></span>Mendeteksi wajah dan merapikan latar…');
      await show(await engine.process(bmp, +($('tolIn') as HTMLInputElement).value));
    } catch (e) {
      last = null;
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
    if (!last?.blob) return;
    saveBlob(`foto_formal_pelantikan.${R.extension}`, last.blob);
    toast('Foto diunduh');
  });
}
