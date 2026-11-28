import { levenshtein } from '../biodata/text';

/** Kelas positif = "tidak sesuai" (ada ketidaksesuaian yang harus terdeteksi). */
export interface Confusion { tp: number; fn: number; fp: number; tn: number; notAssessed: number }

export const emptyConfusion = (): Confusion => ({ tp: 0, fn: 0, fp: 0, tn: 0, notAssessed: 0 });

/**
 * Menambah satu pengamatan. `predicted` null = tidak dinilai (misalnya "Cek sendiri"):
 * dihitung sebagai tidak terdeteksi (konservatif untuk recall) dan dicatat terpisah.
 */
export function addObs(c: Confusion, truthBad: boolean, predicted: boolean | null) {
  if (predicted === null) c.notAssessed++;
  const p = predicted === true;
  if (truthBad && p) c.tp++;
  else if (truthBad) c.fn++;
  else if (p) c.fp++;
  else c.tn++;
}

const ratio = (a: number, b: number) => (b ? a / b : null);
/** Recall ketidaksesuaian = TP / (TP + FN). */
export const recall = (c: Confusion) => ratio(c.tp, c.tp + c.fn);
/** False rejection rate pada berkas yang benar = FP / (FP + TN). */
export const frr = (c: Confusion) => ratio(c.fp, c.fp + c.tn);
export const precision = (c: Confusion) => ratio(c.tp, c.tp + c.fp);
export const accuracy = (c: Confusion) => ratio(c.tp + c.tn, c.tp + c.tn + c.fp + c.fn);

export function mean(xs: number[]): number | null { return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null; }

/** Persentil dengan metode nearest-rank (p95 = nilai ke-⌈0,95·n⌉ setelah diurutkan). */
export function percentile(xs: number[], p: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.max(0, Math.ceil((p / 100) * s.length) - 1)];
}

/** Character error rate = jarak edit / panjang kunci jawaban (setelah normalisasi spasi dan huruf besar). */
export function cer(pred: string, truth: string): number {
  const n = (s: string) => s.toUpperCase().replace(/\s+/g, ' ').trim();
  const t = n(truth), p = n(pred);
  if (!t) return p ? 1 : 0;
  return levenshtein(p, t) / t.length;
}

export const pct = (v: number | null, d = 1) => (v === null ? '–' : `${(v * 100).toFixed(d).replace('.', ',')}%`);
