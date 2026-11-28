import type { Rules } from '../rules';

export type DocRules = Rules['documents'];
export type DocKind = keyof DocRules['items'];
export const DOC_KINDS = ['ijazah', 'ktp', 'skl', 'perubahanNama'] as const satisfies readonly DocKind[];

/** Ukuran satu halaman sumber (setelah rotasi dan potong). */
export interface PageSpec {
  /** Sisi panjang sumber, px. */
  srcLong: number;
  /** Sisi panjang fisik, inci (dari PDF), atau null jika tidak diketahui. */
  inches: number | null;
}

export interface PageBounds {
  /** Sisi panjang awal (target dpi, tidak lebih besar dari sumber). */
  start: number;
  /** Lantai keterbacaan: tidak boleh diturunkan di bawah ini (tidak lebih besar dari sumber). */
  floor: number;
  inches: number;
}

/** Batas resolusi per halaman, lihat `documents.note` di rules.json. */
export function pageBounds(p: PageSpec, kind: DocKind, D: DocRules): PageBounds {
  const inches = p.inches ?? D.items[kind].assumedLongSideIn;
  const start = Math.min(p.srcLong, Math.max(D.minLongSidePx, D.targetDpi * inches));
  const floor = Math.min(p.srcLong, Math.max(D.minLongSidePx, D.minDpi * inches));
  return { start: Math.round(start), floor: Math.round(Math.min(start, floor)), inches };
}

/** Satu percobaan kompresi: faktor skala relatif terhadap `start` dan kualitas JPEG. */
export interface Attempt { k: number; q: number }

/**
 * Urutan percobaan: turunkan kualitas dulu pada resolusi penuh, lalu turunkan resolusi bertahap
 * (×scaleStep) sampai semua halaman menyentuh lantai. Tidak pernah melewati lantai.
 */
export function attempts(bounds: PageBounds[], D: DocRules): Attempt[] {
  const C = D.compression;
  // Turunkan sampai halaman terakhir pun menyentuh lantainya (halaman lain sudah dijepit di lantai).
  const kMin = Math.min(1, ...bounds.map((b) => (b.start ? b.floor / b.start : 1)));
  const out: Attempt[] = [];
  let k = 1;
  for (;;) {
    for (const q of C.qualities) out.push({ k, q });
    if (k <= kMin + 1e-9) break;
    k = Math.max(kMin, k * C.scaleStep);
  }
  return out;
}

/** Sisi panjang halaman untuk percobaan `a`. */
export const longSideAt = (b: PageBounds, a: Attempt) => Math.round(Math.max(b.floor, b.start * a.k));

/** dpi efektif = piksel sisi panjang / inci sisi panjang. */
export const effectiveDpi = (longSide: number, inches: number) => longSide / inches;
