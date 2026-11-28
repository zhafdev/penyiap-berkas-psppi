import { hex, type Img, type ProtectBox } from './types';

/** Piksel terang dan bersaturasi rendah dianggap kandidat latar. */
export function isBgPx(d: Uint8ClampedArray, i: number, tol: number): boolean {
  const r = d[i], g = d[i + 1], b = d[i + 2];
  const mn = Math.min(r, g, b), mx = Math.max(r, g, b);
  return mn >= 255 - tol * 1.6 && mx - mn <= tol * 0.7;
}

/**
 * Flood fill latar dari tepi atas dan tepi kiri-kanan (sampai `seedSidesTo` × tinggi),
 * tidak dari tepi bawah supaya kemeja putih tidak ikut terhapus.
 * Area `protect` (wajah) tidak pernah dianggap latar.
 */
export type Protect = ProtectBox | ((x: number, y: number) => boolean);

export function floodBg(img: Img, tol: number, protectArea: Protect | null, seedSidesTo: number): Uint8Array {
  const b = protectArea && typeof protectArea !== 'function' ? protectArea : null;
  const protect = typeof protectArea === 'function' ? protectArea
    : b ? (x: number, y: number) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 : null;
  const { width: W, height: H, data: d } = img;
  const mask = new Uint8Array(W * H);
  const stack = new Int32Array(W * H);
  let sp = 0;
  const push = (x: number, y: number) => {
    const p = y * W + x;
    if (mask[p]) return;
    if (protect && protect(x, y)) return;
    if (!isBgPx(d, p * 4, tol)) return;
    mask[p] = 1;
    stack[sp++] = p;
  };
  for (let x = 0; x < W; x++) push(x, 0);
  const ys = Math.floor(H * seedSidesTo);
  for (let y = 0; y < ys; y++) { push(0, y); push(W - 1, y); }
  while (sp) {
    const p = stack[--sp], x = p % W, y = (p / W) | 0;
    if (x > 0) push(x - 1, y);
    if (x < W - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < H - 1) push(x, y + 1);
  }
  return mask;
}

/** Erosi mask biner dengan elemen kotak berjari-jari r (memisahkan horizontal lalu vertikal). */
export function erode(m: Uint8Array, W: number, H: number, r: number): Uint8Array {
  const a = new Uint8Array(m.length);
  const out = new Uint8Array(m.length);
  const k = 2 * r + 1;
  // horizontal: piksel tetap 1 jika seluruh jendela [x-r, x+r] bernilai 1
  for (let y = 0; y < H; y++) {
    let run = 0;
    for (let x = 0; x < W; x++) {
      run = m[y * W + x] ? run + 1 : 0;
      if (run >= k) a[y * W + x - r] = 1;
    }
  }
  for (let x = 0; x < W; x++) {
    let run = 0;
    for (let y = 0; y < H; y++) {
      run = a[y * W + x] ? run + 1 : 0;
      if (run >= k) out[(y - r) * W + x] = 1;
    }
  }
  return out;
}

export interface BgStats {
  n: number;
  /** Fraksi piksel latar yang tepat #FFFFFF. */
  whiteFrac: number;
  /** Warna latar non-putih yang paling sering. */
  mode: string;
  mean: [number, number, number];
}

export function bgStats(img: Img, mask: Uint8Array): BgStats {
  const d = img.data;
  let n = 0, white = 0, sr = 0, sg = 0, sb = 0;
  const freq = new Map<number, number>();
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p]) continue;
    n++;
    const i = p * 4, r = d[i], g = d[i + 1], b = d[i + 2];
    if (r === 255 && g === 255 && b === 255) white++;
    else {
      const k = (r << 16) | (g << 8) | b;
      if (freq.size < 50000 || freq.has(k)) freq.set(k, (freq.get(k) ?? 0) + 1);
    }
    sr += r; sg += g; sb += b;
  }
  let top = -1, tc = 0;
  for (const [k, c] of freq) if (c > tc) { tc = c; top = k; }
  return {
    n,
    whiteFrac: n ? white / n : 0,
    mode: top < 0 ? '#FFFFFF' : hex(top >> 16, (top >> 8) & 255, top & 255),
    mean: n ? [sr / n, sg / n, sb / n] : [0, 0, 0],
  };
}

/** Fraksi tepi atas yang termasuk latar; dipakai untuk menilai "latar hampir putih". */
export function borderLightFrac(mask: Uint8Array, W: number): number {
  let n = 0, k = 0;
  for (let x = 0; x < W; x += 4) { k++; if (mask[x]) n++; }
  return k ? n / k : 0;
}

/** Warna piksel di dekat sudut kiri atas, untuk pesan "warna latar di sudut foto …". */
export function cornerHex(img: Img): string {
  const i = (2 * img.width + 2) * 4, d = img.data;
  return hex(d[i], d[i + 1], d[i + 2]);
}

/**
 * Mengubah semua piksel mask menjadi #FFFFFF, lalu menghaluskan tepi 1 px:
 * piksel non-latar yang bersebelahan dengan latar dan masih cukup terang dicampur 50% ke putih.
 * Mengubah `img` di tempat. Mengembalikan jumlah piksel yang diubah di luar mask (untuk audit).
 */
export function whitenAndFeather(img: Img, mask: Uint8Array, tol: number, featherTolFactor: number): number {
  const { width: W, height: H, data: d } = img;
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p]) continue;
    const i = p * 4;
    d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = 255;
  }
  let feathered = 0;
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const p = y * W + x;
      if (mask[p]) continue;
      if (!(mask[p - 1] || mask[p + 1] || mask[p - W] || mask[p + W])) continue;
      const i = p * 4;
      if (isBgPx(d, i, tol * featherTolFactor)) {
        d[i] = (d[i] + 255) >> 1; d[i + 1] = (d[i + 1] + 255) >> 1; d[i + 2] = (d[i + 2] + 255) >> 1;
        feathered++;
      }
    }
  }
  return feathered;
}
