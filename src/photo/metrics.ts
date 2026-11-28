import type { Img, Rect } from './types';

const clampRect = (img: Img, r: Rect, pad = 0) => ({
  x0: Math.max(pad, Math.floor(r.x)),
  x1: Math.min(img.width - 1 - pad, Math.floor(r.x + r.w)),
  y0: Math.max(pad, Math.floor(r.y)),
  y1: Math.min(img.height - 1 - pad, Math.floor(r.y + r.h)),
});

/** Varians Laplacian pada luminans di dalam kotak (langkah 2 px). Makin kecil, makin kabur. */
export function sharpness(img: Img, box: Rect): number {
  const d = img.data, W = img.width;
  const { x0, x1, y0, y1 } = clampRect(img, box, 1);
  const g = (x: number, y: number) => { const i = (y * W + x) * 4; return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; };
  let s = 0, s2 = 0, n = 0;
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      const L = 4 * g(x, y) - g(x - 1, y) - g(x + 1, y) - g(x, y - 1) - g(x, y + 1);
      s += L; s2 += L * L; n++;
    }
  }
  return n ? s2 / n - (s / n) ** 2 : 0;
}

/** Rata-rata saturasi HSV (0–1) di dalam kotak. Foto hitam putih ≈ 0. */
export function meanSaturation(img: Img, box: Rect): number {
  const d = img.data, W = img.width;
  const { x0, x1, y0, y1 } = clampRect(img, box);
  let s = 0, n = 0;
  for (let y = y0; y < y1; y += 3) {
    for (let x = x0; x < x1; x += 3) {
      const i = (y * W + x) * 4;
      const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
      s += mx ? (mx - mn) / mx : 0;
      n++;
    }
  }
  return n ? s / n : 0;
}

/**
 * Indikasi moiré (pola berulang dari memotret layar atau hasil cetak): autokorelasi ternormalisasi
 * turunan kedua horizontal pada lag kecil. Pada foto biasa nilainya dekat 0; pola periodik mendekati 1.
 * Lag 8 tidak dipakai supaya blok JPEG tidak terbaca sebagai moiré.
 */
export function moireScore(img: Img, box: Rect, lagMin: number, lagMax: number): number {
  const d = img.data, W = img.width;
  const { x0, x1, y0, y1 } = clampRect(img, box, 1);
  const g = (x: number, y: number) => { const i = (y * W + x) * 4; return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; };
  const len = x1 - x0;
  if (len < lagMax * 4) return 0;
  const num = new Float64Array(lagMax + 1);
  let den = 0;
  const row = new Float64Array(len);
  for (let y = y0; y < y1; y += 2) {
    let m = 0;
    for (let k = 0; k < len; k++) { const x = x0 + k; row[k] = 2 * g(x, y) - g(x - 1, y) - g(x + 1, y); m += row[k]; }
    m /= len;
    for (let k = 0; k < len; k++) row[k] -= m;
    for (let k = 0; k < len; k++) den += row[k] * row[k];
    for (let lag = lagMin; lag <= lagMax; lag++) {
      let s = 0;
      for (let k = 0; k + lag < len; k++) s += row[k] * row[k + lag];
      num[lag] += s;
    }
  }
  if (den < 1e-6 * len) return 0;
  let best = 0;
  for (let lag = lagMin; lag <= lagMax; lag++) best = Math.max(best, num[lag] / den);
  return best;
}

/**
 * Indikasi bingkai layar/scan: pita tepi atas dan bagian atas tepi kiri/kanan gelap dan rata.
 * (Bagian bawah tidak dipakai karena jas hitam memang menyentuh tepi bawah dan sisi bawah.)
 */
export function darkBorderSides(img: Img, band: number, maxL: number, maxStd: number): number {
  const W = img.width, H = img.height, d = img.data;
  const bw = Math.max(2, Math.round(Math.min(W, H) * band));
  const stats = (x0: number, y0: number, x1: number, y1: number) => {
    let s = 0, s2 = 0, n = 0;
    for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
      const i = (y * W + x) * 4, v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      s += v; s2 += v * v; n++;
    }
    const m = n ? s / n : 255;
    return { m, sd: n ? Math.sqrt(Math.max(0, s2 / n - m * m)) : 0 };
  };
  const dark = (r: { m: number; sd: number }) => r.m <= maxL && r.sd <= maxStd;
  let sides = 0;
  if (dark(stats(0, 0, W, bw))) sides++;
  if (dark(stats(0, 0, bw, H >> 1))) sides++;
  if (dark(stats(W - bw, 0, W, H >> 1))) sides++;
  return sides;
}
