export interface BBox { x0: number; y0: number; x1: number; y1: number }
export interface OcrWord { text: string; conf: number; bbox: BBox }
export interface OcrLine { text: string; conf: number; bbox: BBox; words: OcrWord[] }
/** Hasil OCR satu halaman. Hanya di memori; tidak pernah ditampilkan mentah atau disimpan. */
export interface OcrPage { width: number; height: number; lines: OcrLine[]; ms: number }

/** Nilai hasil baca dari dokumen, dengan asal dan keyakinan. */
export interface Extracted<T = string> {
  value: T;
  /** Keyakinan 0–100 (rata-rata keyakinan kata OCR, dikurangi jika pola tebakan). */
  conf: number;
  /** Kotak area asal di halaman OCR, untuk potongan gambar pembanding. */
  bbox: BBox | null;
  /** Wajib dicek ulang walaupun keyakinannya tinggi (misalnya bacaan tidak sepakat). */
  review?: boolean;
}

export const unionBox = (bs: BBox[]): BBox | null => bs.length
  ? { x0: Math.min(...bs.map((b) => b.x0)), y0: Math.min(...bs.map((b) => b.y0)), x1: Math.max(...bs.map((b) => b.x1)), y1: Math.max(...bs.map((b) => b.y1)) }
  : null;
