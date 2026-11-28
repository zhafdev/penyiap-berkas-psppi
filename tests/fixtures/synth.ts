/**
 * Fixture potret sintetis (bukan foto orang sungguhan). Bentuk sederhana: latar, rambut, wajah,
 * leher, jas hitam, kemeja putih, dasi. Posisi wajah disuntikkan langsung ke pipeline karena
 * detektor wajah tidak mengenali gambar sintetis.
 */
import type { CropScale } from '../../src/photo/pipeline';
import { makeImg, type Face, type Img, type Rect } from '../../src/photo/types';

type RGB = [number, number, number];

export interface SynthOpts {
  W?: number;
  H?: number;
  bg?: RGB;
  /** Pusat kepala (x) dan skala; 1 = ukuran normal. */
  scale?: number;
  /** Geser seluruh orang ke bawah (px). */
  dy?: number;
  /** Lebar badan bawah sebagai fraksi lebar gambar (>1 berarti bahu keluar bingkai). */
  bodyFrac?: number;
  /** Bayangan abu-abu di belakang kepala. */
  shadow?: { gray: number; dx: number };
  grayscale?: boolean;
  jacket?: RGB;
  tie?: RGB;
  shirt?: RGB;
}

export const SKIN: RGB = [214, 170, 140];
export const HAIR: RGB = [40, 30, 22];

export interface Synth { img: Img; face: Face; headTop: number; chin: number }

export function synthPortrait(o: SynthOpts = {}): Synth {
  const W = o.W ?? 900, H = o.H ?? 1200, s = o.scale ?? 1, dy = o.dy ?? 0;
  const img = makeImg(W, H, o.bg ?? [253, 253, 253]);
  const d = img.data;
  const set = (x: number, y: number, c: RGB) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  };
  const ellipse = (cx: number, cy: number, rx: number, ry: number, c: RGB) => {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++)
      for (let x = Math.floor(cx - rx); x <= cx + rx; x++)
        if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) set(x, y, c);
  };
  const rect = (x0: number, y0: number, x1: number, y1: number, c: RGB) => {
    for (let y = Math.floor(y0); y < y1; y++) for (let x = Math.floor(x0); x < x1; x++) set(x, y, c);
  };

  const cx = W / 2;
  const faceCy = 500 * s + dy, faceRy = 140 * s, faceRx = 110 * s;
  const hairCy = faceCy - 50 * s, hairRy = 110 * s, hairRx = 122 * s;
  const chin = faceCy + faceRy;
  const headTop = hairCy - hairRy;

  if (o.shadow) ellipse(cx + o.shadow.dx * s, faceCy - 20 * s, 210 * s, 260 * s, [o.shadow.gray, o.shadow.gray, o.shadow.gray]);

  // Badan: leher, bahu melebar, lalu badan selebar bodyFrac × W sampai tepi bawah.
  const jacket = o.jacket ?? [25, 25, 30];
  const bodyHalf = ((o.bodyFrac ?? 0.66) * W) / 2;
  const neckTop = chin - 20 * s, shoulderTop = chin + 40 * s, shoulderFull = chin + 160 * s;
  rect(cx - 50 * s, neckTop, cx + 50 * s, shoulderTop + 1, SKIN);
  for (let y = Math.floor(shoulderTop); y < H; y++) {
    const t = Math.min(1, (y - shoulderTop) / (shoulderFull - shoulderTop));
    const half = 100 * s + t * (bodyHalf - 100 * s);
    rect(cx - half, y, cx + half, y + 1, jacket);
  }
  rect(cx - 30 * s, shoulderTop, cx + 30 * s, H, o.shirt ?? [246, 246, 246]);
  rect(cx - 9 * s, shoulderTop + 8 * s, cx + 9 * s, H, o.tie ?? [20, 20, 24]);

  ellipse(cx, hairCy, hairRx, hairRy, HAIR);
  ellipse(cx, faceCy, faceRx, faceRy, SKIN);
  // fitur wajah kecil supaya ada tekstur (ketajaman)
  ellipse(cx - 40 * s, faceCy - 30 * s, 14 * s, 7 * s, [60, 40, 35]);
  ellipse(cx + 40 * s, faceCy - 30 * s, 14 * s, 7 * s, [60, 40, 35]);
  rect(cx - 30 * s, faceCy + 70 * s, cx + 30 * s, faceCy + 78 * s, [150, 70, 70]);

  if (o.grayscale) {
    for (let i = 0; i < d.length; i += 4) {
      const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      d[i] = d[i + 1] = d[i + 2] = g;
    }
  }

  // Kotak wajah kira-kira seperti keluaran detektor: alis sampai dagu.
  const box: Rect = { x: cx - faceRx * 0.95, y: faceCy - faceRy * 0.65, w: faceRx * 1.9, h: faceRy * 1.65 };
  return { img, face: { box, score: 0.9 }, headTop, chin };
}

/** Potong-skala bilinear murni (pengganti drawImage di Node). Di luar sumber = putih. */
export function jsCropScale(src: Img): CropScale {
  return (r: Rect, outW: number, outH: number) => {
    const out = makeImg(outW, outH, [255, 255, 255]);
    const sx = r.w / outW, sy = r.h / outH, S = src.data, D = out.data, W = src.width, H = src.height;
    for (let y = 0; y < outH; y++) {
      const fy = r.y + (y + 0.5) * sy - 0.5;
      const y0 = Math.floor(fy), ty = fy - y0;
      for (let x = 0; x < outW; x++) {
        const fx = r.x + (x + 0.5) * sx - 0.5;
        const x0 = Math.floor(fx), tx = fx - x0;
        if (x0 < 0 || y0 < 0 || x0 + 1 >= W || y0 + 1 >= H) {
          // tepi: tetangga terdekat jika masih di dalam, putih jika di luar
          const nx = Math.round(fx), ny = Math.round(fy);
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const i = (ny * W + nx) * 4, o = (y * outW + x) * 4;
          D[o] = S[i]; D[o + 1] = S[i + 1]; D[o + 2] = S[i + 2];
          continue;
        }
        const i00 = (y0 * W + x0) * 4, i10 = i00 + 4, i01 = i00 + W * 4, i11 = i01 + 4;
        const o = (y * outW + x) * 4;
        for (let c = 0; c < 3; c++) {
          const a = S[i00 + c] * (1 - tx) + S[i10 + c] * tx;
          const b = S[i01 + c] * (1 - tx) + S[i11 + c] * tx;
          D[o + c] = Math.round(a * (1 - ty) + b * ty);
        }
      }
    }
    return out;
  };
}

/** Encoder palsu: "JPEG" berukuran sesuai kualitas, decode mengembalikan gambar yang sama. */
export function fakeCodec(img: Img, bytesAt: (q: number) => number = (q) => Math.round(q * 1_000_000)) {
  return {
    encode: async (_: Img, q: number) => new Blob([new Uint8Array(bytesAt(q))]),
    decode: async () => img,
  };
}
