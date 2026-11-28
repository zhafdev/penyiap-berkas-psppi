import { attempts, effectiveDpi, longSideAt, pageBounds, type Attempt, type DocKind, type DocRules, type PageSpec } from './plan';
import type { JpegPage } from './pdf';

export interface FitResult {
  pdf: Uint8Array;
  attempt: Attempt;
  pages: { longSide: number; dpi: number }[];
  underLimit: boolean;
  /** Semua halaman sudah di lantai resolusi pada percobaan terakhir. */
  floorHit: boolean;
  tries: number;
}

export type EncodePage = (index: number, longSide: number, q: number) => Promise<{ jpeg: Uint8Array; w: number; h: number }>;
export type BuildPdf = (pages: JpegPage[]) => Promise<Uint8Array>;

/**
 * Mencari percobaan pertama yang menghasilkan PDF ≤ batas. Jika sampai lantai resolusi tetap
 * terlalu besar, mengembalikan hasil terkecil dengan `underLimit = false` (tidak merusak keterbacaan).
 */
export async function fitUnder(
  specs: PageSpec[], kind: DocKind, D: DocRules,
  encode: EncodePage, build: BuildPdf,
  onTry?: (n: number, total: number, a: Attempt) => void,
): Promise<FitResult> {
  const maxBytes = D.items[kind].maxBytes;
  const bounds = specs.map((s) => pageBounds(s, kind, D));
  const list = attempts(bounds, D);
  let last: FitResult | null = null;
  for (let n = 0; n < list.length; n++) {
    const a = list[n];
    onTry?.(n + 1, list.length, a);
    const sides = bounds.map((b) => longSideAt(b, a));
    const jpegs: JpegPage[] = [];
    let sum = 0;
    for (let i = 0; i < specs.length; i++) {
      const e = await encode(i, sides[i], a.q);
      jpegs.push({ ...e, inches: bounds[i].inches });
      sum += e.jpeg.length;
    }
    const isLast = n === list.length - 1;
    // PDF hanya disusun jika perkiraan sudah di bawah batas (atau ini percobaan terakhir).
    if (sum > maxBytes * D.compression.sizeMargin && !isLast) continue;
    const pdf = await build(jpegs);
    last = {
      pdf, attempt: a, tries: n + 1,
      pages: sides.map((s, i) => ({ longSide: s, dpi: effectiveDpi(s, bounds[i].inches) })),
      underLimit: pdf.length <= maxBytes,
      floorHit: sides.every((s, i) => s <= bounds[i].floor),
    };
    if (last.underLimit) return last;
  }
  return last!;
}
