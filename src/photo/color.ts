/** Konversi warna untuk penilaian "ala color picker". */
export type Lab = [number, number, number];

const lin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);

/** sRGB (0–255) ke CIELAB (D65). */
export function rgbToLab(r: number, g: number, b: number): Lab {
  const R = lin(r), G = lin(g), B = lin(b);
  const X = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047;
  const Y = 0.2126729 * R + 0.7151522 * G + 0.072175 * B;
  const Z = (0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883;
  const fx = f(X), fy = f(Y), fz = f(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export const chroma = (l: Lab) => Math.hypot(l[1], l[2]);
export const hueDeg = (l: Lab) => ((Math.atan2(l[2], l[1]) * 180) / Math.PI + 360) % 360;
export const deltaE = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Nama warna kasar dalam bahasa Indonesia, untuk pesan seperti "Dasi tampak merah". */
export function colorName(l: Lab): string {
  const C = chroma(l), L = l[0];
  if (C < 12) return L < 30 ? 'hitam' : L < 70 ? 'abu-abu' : 'putih';
  const h = hueDeg(l);
  if (h < 50 || h >= 345) return L < 35 ? 'merah tua' : 'merah';
  if (h < 80) return L < 50 ? 'cokelat' : 'oranye';
  if (h < 110) return L < 50 ? 'cokelat' : 'kuning';
  if (h < 200) return 'hijau';
  if (h < 300) return L < 30 ? 'biru tua' : 'biru';
  return 'ungu/merah muda';
}
