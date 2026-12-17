import { ocrDigits } from '../biodata/fields';
import { squash } from '../biodata/text';
import { ctx2d, makeCanvas, type AnyCanvas } from '../util/canvas';
import { recognizeRegions, type RegionJob, type RegionRead } from './engine';
import { planCrops, type CropKey, type CropPlan, type KtpLayout } from './ktpLayout';
import { alamatFromParts, parseKtpDetailed, type AlamatParts, type KtpData } from './ktpParser';
import { cleanValueWords, decideNik, decideRtRw, pickText, type DigitRead } from './ktpRefine';
import { unionBox, type OcrLine, type OcrPage, type OcrWord } from './types';

/** Potongan yang sudah diperbesar, dengan cara memetakan koordinatnya kembali ke halaman. */
interface Crop { plan: CropPlan; image: AnyCanvas; scale: number }

/**
 * Memotong area nilai dari kanvas asli, memperbesar dengan interpolasi halus, lalu abu-abu dengan
 * regangan kontras. Tidak memakai binarisasi (pada uji awal hasilnya jauh lebih buruk).
 * `white` < 1 menurunkan titik putih ke antara tinta dan latar (levels), sehingga garis motif yang
 * lebih terang dari tinta memudar; gradasi tepi huruf tetap dipertahankan (tetap abu-abu).
 */
export function cropForOcr(src: AnyCanvas, plan: CropPlan, scale: number, white = 1): Crop {
  const { x0, y0, x1, y1 } = plan.rect;
  const w = Math.max(1, Math.round((x1 - x0) * scale)), h = Math.max(1, Math.round((y1 - y0) * scale));
  const c = makeCanvas(w, h);
  const x = ctx2d(c);
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = 'high';
  x.drawImage(src as CanvasImageSource, x0, y0, x1 - x0, y1 - y0, 0, 0, w, h);
  const id = x.getImageData(0, 0, w, h), d = id.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) { const g = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0; d[i] = g; hist[g]++; }
  const n = d.length / 4;
  const pct = (q: number) => { let a = 0; for (let v = 0; v < 256; v++) { a += hist[v]; if (a >= n * q) return v; } return 255; };
  const lo = pct(white < 1 ? 0.02 : 0.005);
  const hi = white < 1 ? lo + white * (pct(0.5) - lo) : pct(0.995);
  const k = 255 / Math.max(1, hi - lo);
  for (let i = 0; i < d.length; i += 4) { const v = Math.max(0, Math.min(255, (d[i] - lo) * k)); d[i] = d[i + 1] = d[i + 2] = v; }
  x.putImageData(id, 0, 0);
  return { plan, image: c, scale };
}

/**
 * Faktor pembesaran terhadap tinggi baris. Jika baris sudah tinggi, faktornya diturunkan supaya
 * tinggi huruf hasil pembesaran tidak melebihi `cap` px (huruf yang terlalu besar justru lebih lambat).
 */
export function scalesFor(lineH: number, factors: number[], cap = 130): number[] {
  const top = factors[factors.length - 1];
  if (lineH * top <= cap) return factors;
  return factors.map((f) => (f / top) * (cap / lineH));
}

/**
 * Varian baca per area: [faktor pembesaran, titik putih]. NIK dan RT/RW dibaca pada 3 skala (3–5×).
 * Tiga varian pertama selalu dibaca; tiga sisanya hanya untuk area yang bacaannya belum sepakat,
 * supaya KTP yang jelas tetap cepat dan KTP yang sulit mendapat lebih banyak bacaan.
 */
type Variant = [factor: number, white: number];
const VARIANTS: Record<CropKey, Variant[]> = {
  nik: [[3, 1], [4, 1], [5, 1], [3, 0.6], [4, 0.6], [5, 0.6]],
  rtrw: [[3, 1], [4, 1], [5, 1], [3, 0.6], [4, 0.6], [5, 0.6]],
  alamat: [[2, 1], [3, 0.75], [2, 0.55], [3, 1], [2, 0.75], [3, 0.55]],
  keldesa: [[2, 1], [3, 0.75], [2, 0.55], [3, 1], [2, 0.75], [3, 0.55]],
  kecamatan: [[2, 1], [3, 0.75], [2, 0.55], [3, 1], [2, 0.75], [3, 0.55]],
};
const STAGE1 = 3;

const mapWord = (w: OcrWord, c: Crop): OcrWord => ({
  ...w,
  bbox: { x0: c.plan.rect.x0 + w.bbox.x0 / c.scale, y0: c.plan.rect.y0 + w.bbox.y0 / c.scale, x1: c.plan.rect.x0 + w.bbox.x1 / c.scale, y1: c.plan.rect.y0 + w.bbox.y1 / c.scale },
});
const wordsOf = (r: RegionRead, c: Crop) => r.lines.flatMap((l: OcrLine) => l.words.map((w) => mapWord(w, c)));

export interface KtpReadResult {
  data: KtpData;
  /** 'ok' = pass kedua berjalan; 'gagal' = pass kedua galat, dipakai hasil pass pertama; 'lewat' = tata letak tidak dikenali. */
  pass2: 'ok' | 'gagal' | 'lewat';
  /** Jumlah potongan yang dibaca ulang. */
  reads: number;
  ms: number;
}

type ByKey = Map<CropKey, { read: RegionRead; crop: Crop }[]>;

/**
 * Membaca KTP: pass pertama (seluruh halaman, sudah dilakukan) untuk label dan posisi baris,
 * lalu pass kedua per area untuk NIK, RT/RW, Alamat, Kel/Desa, dan Kecamatan.
 */
export async function readKtp(image: AnyCanvas, page: OcrPage): Promise<KtpReadResult> {
  const t0 = performance.now();
  const p1 = parseKtpDetailed(page.lines, page.width);
  const done = (data: KtpData, pass2: KtpReadResult['pass2'], reads = 0): KtpReadResult => ({ data, pass2, reads, ms: performance.now() - t0 });
  // Tata letak tidak dikenali, tetapi deretan NIK ditemukan: NIK tetap dibaca ulang dari barisnya sendiri.
  const plans = p1.layout ? planCrops(p1.layout, page.lines, page.height) : nikOnlyPlan(p1.data.nik?.bbox ?? null, page);
  if (!plans.length) return done(markReview(p1.data), 'lewat');

  const byKey: ByKey = new Map();
  const run = async (list: { plan: CropPlan; variants: Variant[] }[]) => {
    const crops: Crop[] = [];
    const jobs: RegionJob[] = [];
    for (const { plan, variants } of list) {
      const factors = scalesFor(plan.lineH, [...new Set(VARIANTS[plan.key].map((v) => v[0]))]);
      const factorOf = new Map([...new Set(VARIANTS[plan.key].map((v) => v[0]))].map((f, i) => [f, factors[i]]));
      for (const [f, white] of variants) {
        const c = cropForOcr(image, plan, factorOf.get(f)!, white);
        const key = `${plan.key}#${crops.length}`;
        crops.push(c);
        jobs.push(plan.key === 'nik' ? { key, image: c.image, psm: '7', whitelist: '0123456789', lang: 'eng' }
          : plan.key === 'rtrw' ? { key, image: c.image, psm: '7', whitelist: '0123456789/' }
          : { key, image: c.image, psm: '6' });
      }
    }
    if (!jobs.length) return 0;
    for (const r of await recognizeRegions(jobs)) {
      const [k, i] = r.key.split('#');
      const arr = byKey.get(k as CropKey) ?? [];
      arr.push({ read: r, crop: crops[+i] });
      byKey.set(k as CropKey, arr);
    }
    return jobs.length;
  };

  let n = 0;
  try {
    n += await run(plans.map((plan) => ({ plan, variants: VARIANTS[plan.key].slice(0, STAGE1) })));
    const open = plans.filter((plan) => !settled(plan.key, byKey, p1.data, p1.layout));
    n += await run(open.map((plan) => ({ plan, variants: VARIANTS[plan.key].slice(STAGE1) })));
  } catch {
    return done(markReview(p1.data), 'gagal', n);
  }
  if (!p1.layout) {
    const data = mergeKtp(p1.data, {}, null, byKey);
    return done(data.alamat ? { ...data, alamat: { ...data.alamat, review: true } } : data, 'ok', n);
  }
  return done(mergeKtp(p1.data, p1.parts, p1.layout, byKey), 'ok', n);
}

/** Bacaan tahap pertama sudah sepakat sehingga varian tambahan tidak perlu dibaca. */
function settled(key: CropKey, byKey: ByKey, p1: KtpData, L: KtpLayout | null): boolean {
  const rs = byKey.get(key) ?? [];
  if (key === 'nik') {
    const d = decideNik(rs.map(({ read }) => ({ digits: read.text.replace(/\D/g, ''), conf: read.conf })), p1.tanggal?.value ?? null);
    return !!d && !d.review;
  }
  if (key === 'rtrw') {
    const d = decideRtRw(rs.map(({ read }) => ({ text: read.text, conf: read.conf })));
    return !!d && !d.review;
  }
  if (!L) return true;
  const win = pickText(rs.map(({ read, crop }) => ({ text: textOf(cleanFor(L)(wordsOf(read, crop))), conf: read.conf })));
  return !!win && win.votes >= 2;
}

const cleanFor = (L: KtpLayout | null) => (ws: OcrWord[]) =>
  (L ? cleanValueWords(ws, { rightLimit: L.rightLimit, lineH: L.lineH, valueLeft: L.valueLeft }) : ws);
const textOf = (ws: OcrWord[]) => squash(ws.map((w) => w.text).join(' ').replace(/^[\s:;.,\-–]+/, '').replace(/[\s.,]+$/, ''));

/** Potongan baris NIK dari kotak deretan 16 digit (tanpa geometri kartu). */
function nikOnlyPlan(b: { x0: number; y0: number; x1: number; y1: number } | null, page: OcrPage): CropPlan[] {
  if (!b) return [];
  const h = b.y1 - b.y0;
  return [{ key: 'nik', lineH: h, rect: { x0: Math.max(0, b.x0 - 0.4 * h), y0: Math.max(0, b.y0 - 0.35 * h), x1: Math.min(page.width, b.x1 + 0.8 * h), y1: Math.min(page.height, b.y1 + 0.35 * h) } }];
}

/** Tanpa pass kedua: hasil pass pertama dipakai dan wajib dicek ulang. */
function markReview(d: KtpData): KtpData {
  const out = { ...d };
  if (out.nik) out.nik = { ...out.nik, review: true };
  if (out.alamat) out.alamat = { ...out.alamat, review: true };
  return out;
}

const boxOf = (ws: OcrWord[]) => unionBox(ws.map((w) => w.bbox));

function mergeKtp(p1: KtpData, parts1: AlamatParts, L: KtpLayout | null, byKey: Map<CropKey, { read: RegionRead; crop: Crop }[]>): KtpData {
  const out: KtpData = { ...p1 };
  const clean = (ws: OcrWord[]) => (L ? cleanValueWords(ws, { rightLimit: L.rightLimit, lineH: L.lineH, valueLeft: L.valueLeft }) : ws);

  // NIK: voting per digit dari semua varian; pass pertama hanya sebagai kandidat tambahan.
  const nikReads = byKey.get('nik') ?? [];
  if (nikReads.length) {
    const reads: DigitRead[] = nikReads.map(({ read }) => ({ digits: read.text.replace(/\D/g, ''), conf: read.conf }));
    if (p1.nik?.value.length === 16) reads.push({ digits: p1.nik.value, conf: p1.nik.conf, weight: 0.5 });
    const d = decideNik(reads, p1.tanggal?.value ?? null);
    if (d) {
      // Kotak asal: bacaan yang hasilnya sama dengan nilai terpilih.
      const same = nikReads.filter(({ read }) => read.text.replace(/\D/g, '') === d.value);
      const words = (same.length ? same : nikReads).slice(0, 1).flatMap(({ read, crop }) => wordsOf(read, crop));
      out.nik = { value: d.value, conf: d.conf, bbox: boxOf(words) ?? p1.nik?.bbox ?? null, review: d.review };
    } else if (p1.nik) {
      out.nik = { ...p1.nik, value: ocrDigits(p1.nik.value), review: true };
    }
  }

  // Alamat, Kel/Desa, Kecamatan: teks yang paling disepakati antarvarian; yang tidak terbaca memakai
  // pass pertama (ditandai cek ulang) atau dilewati, tidak ditebak.
  const parts: AlamatParts = {};
  const confs: number[] = [];
  let review = false;
  for (const k of ['alamat', 'keldesa', 'kecamatan'] as const) {
    const variants = (byKey.get(k) ?? []).map(({ read, crop }) => {
      const words = clean(wordsOf(read, crop));
      const text = squash(words.map((w) => w.text).join(' ').replace(/^[\s:;.,\-–]+/, '').replace(/[\s.,]+$/, ''));
      return { text, words, conf: words.length ? words.reduce((a, w) => a + w.conf, 0) / words.length : 0 };
    });
    const win = pickText(variants);
    // Tidak ada dua varian yang sepakat dan keyakinannya rendah: baris dianggap tidak terbaca (tidak ditebak).
    const unreadable = !!win && win.votes < 2 && win.of > 2 && win.conf < 60;
    if (unreadable) review = true;
    if (win && !unreadable) {
      parts[k] = { text: win.text, words: win.words };
      // Keyakinan dari kesepakatan antarvarian dan keyakinan OCR (sama dengan voting digit).
      confs.push(60 * (win.votes / win.of) + 0.4 * win.conf);
      if (win.votes * 2 <= win.of) review = true;
    } else if (parts1[k]) { parts[k] = parts1[k]; review = true; }
  }
  const rr = byKey.get('rtrw') ?? [];
  const rtrw = rr.length ? decideRtRw(rr.map(({ read }) => ({ text: read.text, conf: read.conf }))) : null;
  if (rtrw) {
    const same = rr.filter(({ read }) => read.text.replace(/\D/g, '').replace(/^(\d{3})[71](\d{3})$/, '$1$2') === rtrw.rt + rtrw.rw);
    parts.rtrw = { rt: rtrw.rt, rw: rtrw.rw, words: clean((same.length ? same : rr).slice(0, 1).flatMap(({ read, crop }) => wordsOf(read, crop))) };
    if (rtrw.review) review = true;
  } else if (parts1.rtrw) { parts.rtrw = parts1.rtrw; review = true; }
  if (rtrw) confs.push(rtrw.conf);
  if (!L) return out; // tanpa geometri kartu hanya NIK yang dibaca ulang
  const alamat = alamatFromParts(parts, confs.length ? Math.round(Math.min(...confs)) : undefined);
  if (alamat) out.alamat = review ? { ...alamat, review: true } : alamat;
  return out;
}
