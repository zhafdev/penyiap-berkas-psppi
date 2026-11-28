/** Gambar RGBA mentah, kompatibel dengan ImageData tetapi bisa dibuat di Node untuk tes. */
export interface Img {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface Rect { x: number; y: number; w: number; h: number }
export interface ProtectBox { x0: number; x1: number; y0: number; y1: number }
export interface Pt { x: number; y: number }

/** Hasil deteksi satu wajah, dalam koordinat gambar kerja. */
export interface Face {
  box: Rect;
  score: number;
  /** 68 titik landmark (tahap 2). Kosong jika hanya detektor yang dipakai. */
  landmarks?: Pt[];
}

export function makeImg(width: number, height: number, fill?: [number, number, number]): Img {
  const data = new Uint8ClampedArray(width * height * 4);
  if (fill) {
    for (let i = 0; i < data.length; i += 4) {
      data[i] = fill[0]; data[i + 1] = fill[1]; data[i + 2] = fill[2]; data[i + 3] = 255;
    }
  } else {
    for (let i = 3; i < data.length; i += 4) data[i] = 255;
  }
  return { width, height, data };
}

export const hex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();
