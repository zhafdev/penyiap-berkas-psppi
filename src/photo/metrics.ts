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

/** Rata-rata (maks − min) kanal RGB; mendekati 0 untuk foto hitam putih. */
export function colorfulness(img: Img, box: Rect): number {
  const d = img.data, W = img.width;
  const { x0, x1, y0, y1 } = clampRect(img, box);
  let s = 0, n = 0;
  for (let y = y0; y < y1; y += 3) {
    for (let x = x0; x < x1; x += 3) {
      const i = (y * W + x) * 4;
      s += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
      n++;
    }
  }
  return n ? s / n : 0;
}
