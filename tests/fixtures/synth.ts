/**
 * Fixture potret sintetis (bukan foto orang sungguhan). Bentuk sederhana: latar, rambut/jilbab,
 * wajah, leher, jas, kemeja, dasi. Posisi wajah dan 68 landmark tiruan disuntikkan langsung ke
 * pipeline karena detektor wajah tidak mengenali gambar sintetis.
 */
import type { CropScale } from '../../src/photo/pipeline';
import { makeImg, type Face, type Img, type Pt, type Rect } from '../../src/photo/types';

type RGB = [number, number, number];

export interface SynthOpts {
  W?: number;
  H?: number;
  bg?: RGB;
  /** Skala orang; 1 = ukuran normal. */
  scale?: number;
  /** Geser seluruh orang ke bawah (px). */
  dy?: number;
  /** Lebar badan bawah sebagai fraksi lebar gambar (>1 berarti bahu keluar bingkai). */
  bodyFrac?: number;
  /** Bayangan abu-abu di belakang kepala. */
  shadow?: { gray: number; dx: number };
  grayscale?: boolean;
  jacket?: RGB;
  /** Garis-garis pada jas (amplitudo kecerahan). */
  jacketStripes?: number;
  /** null = tanpa dasi. */
  tie?: RGB | null;
  shirt?: RGB;
  /** Jilbab dengan warna ini (rambut tidak digambar). */
  hijab?: RGB;
  /** Kemiringan kepala (derajat) pada landmark. */
  rollDeg?: number;
  /** Pergeseran hidung, dalam fraksi jarak antarmata. */
  yaw?: number;
  /** Bukaan mulut dalam px (skala 1) dan gigi putih di dalamnya. */
  mouthOpen?: number;
  teeth?: boolean;
  sunglasses?: boolean;
  mask?: RGB;
  moire?: boolean;
  darkFrame?: boolean;
  noLandmarks?: boolean;
}

export const SKIN: RGB = [214, 170, 140];
export const HAIR: RGB = [40, 30, 22];

export interface Synth { img: Img; face: Face; headTop: number; chin: number }

/** 68 landmark tiruan sesuai bentuk wajah sintetis (skema iBUG). */
export function synthLandmarks(cx: number, cy: number, rx: number, ry: number, s: number, o: SynthOpts): Pt[] {
  const p: Pt[] = [];
  for (let i = 0; i <= 16; i++) { const t = Math.PI - (i * Math.PI) / 16; p.push({ x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) }); }
  for (let i = 0; i < 5; i++) p.push({ x: cx - 75 * s + i * 13.75 * s, y: cy - 55 * s });
  for (let i = 0; i < 5; i++) p.push({ x: cx + 20 * s + i * 13.75 * s, y: cy - 55 * s });
  const iod = 80 * s, ny = (o.yaw ?? 0) * iod;
  for (let i = 0; i < 4; i++) p.push({ x: cx + ny, y: cy - 35 * s + i * 20 * s });
  for (let i = 0; i < 5; i++) p.push({ x: cx + ny - 20 * s + i * 10 * s, y: cy + 38 * s });
  const eye = (ex: number) => {
    const ey = cy - 30 * s, rxE = 14 * s, ryE = 7 * s;
    return [[-1, 0], [-0.5, -1], [0.5, -1], [1, 0], [0.5, 1], [-0.5, 1]].map(([a, b]) => ({ x: ex + a * rxE, y: ey + b * ryE }));
  };
  p.push(...eye(cx - 40 * s), ...eye(cx + 40 * s));
  const my = cy + 74 * s, open = (o.mouthOpen ?? 0) * s;
  const outer: [number, number][] = [[-30, 0], [-20, -6], [-10, -8], [0, -8], [10, -8], [20, -6], [30, 0], [20, 8 + open / 2], [10, 10 + open / 2], [0, 10 + open / 2], [-10, 10 + open / 2], [-20, 8 + open / 2]];
  p.push(...outer.map(([a, b]) => ({ x: cx + a * s, y: my + b * s - (b < 0 ? open / 2 : 0) })));
  const inner: [number, number][] = [[-24, 0], [-12, -1], [0, -1], [12, -1], [24, 0], [12, 1], [0, 1], [-12, 1]];
  p.push(...inner.map(([a, b]) => ({ x: cx + a * s, y: my + b * (s + open / 2) })));
  const r = ((o.rollDeg ?? 0) * Math.PI) / 180;
  if (!r) return p;
  const c = Math.cos(r), sn = Math.sin(r);
  return p.map((q) => ({ x: cx + (q.x - cx) * c - (q.y - cy) * sn, y: cy + (q.x - cx) * sn + (q.y - cy) * c }));
}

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
  const rect = (x0: number, y0: number, x1: number, y1: number, c: RGB | ((x: number, y: number) => RGB)) => {
    for (let y = Math.floor(y0); y < y1; y++) for (let x = Math.floor(x0); x < x1; x++) set(x, y, typeof c === 'function' ? c(x, y) : c);
  };

  const cx = W / 2;
  const faceCy = 500 * s + dy, faceRy = 140 * s, faceRx = 110 * s;
  const hairCy = faceCy - 50 * s, hairRy = 110 * s, hairRx = 122 * s;
  const chin = faceCy + faceRy;
  const hijabCy = faceCy + 20 * s, hijabRy = 230 * s, hijabRx = 175 * s;
  const headTop = o.hijab ? hijabCy - hijabRy : hairCy - hairRy;

  if (o.shadow) ellipse(cx + o.shadow.dx * s, faceCy - 20 * s, 210 * s, 260 * s, [o.shadow.gray, o.shadow.gray, o.shadow.gray]);

  // Badan: leher, bahu melebar, lalu badan selebar bodyFrac × W sampai tepi bawah.
  const jacket = o.jacket ?? [25, 25, 30];
  const stripes = o.jacketStripes ?? 0;
  const jacketAt = (x: number): RGB => {
    if (!stripes) return jacket;
    const v = Math.floor(x / (6 * s)) % 2 ? stripes : 0;
    return [Math.min(255, jacket[0] + v), Math.min(255, jacket[1] + v), Math.min(255, jacket[2] + v)];
  };
  const bodyHalf = ((o.bodyFrac ?? 0.66) * W) / 2;
  const neckTop = chin - 20 * s, shoulderTop = chin + 40 * s, shoulderFull = chin + 160 * s;
  rect(cx - 50 * s, neckTop, cx + 50 * s, shoulderTop + 1, SKIN);
  for (let y = Math.floor(shoulderTop); y < H; y++) {
    const t = Math.min(1, (y - shoulderTop) / (shoulderFull - shoulderTop));
    const half = 100 * s + t * (bodyHalf - 100 * s);
    rect(cx - half, y, cx + half, y + 1, (x) => jacketAt(x));
  }
  rect(cx - 45 * s, shoulderTop, cx + 45 * s, H, o.shirt ?? [246, 246, 246]);
  if (o.tie !== null) rect(cx - 9 * s, shoulderTop + 8 * s, cx + 9 * s, H, o.tie ?? [20, 20, 24]);

  if (o.hijab) ellipse(cx, hijabCy, hijabRx, hijabRy, o.hijab);
  else ellipse(cx, hairCy, hairRx, hairRy, HAIR);
  ellipse(cx, faceCy, faceRx, faceRy, SKIN);
  // fitur wajah: mata dan mulut
  ellipse(cx - 40 * s, faceCy - 30 * s, 14 * s, 7 * s, [60, 40, 35]);
  ellipse(cx + 40 * s, faceCy - 30 * s, 14 * s, 7 * s, [60, 40, 35]);
  const open = (o.mouthOpen ?? 0) * s;
  rect(cx - 30 * s, faceCy + 66 * s - open / 2, cx + 30 * s, faceCy + 84 * s + open / 2, [150, 70, 70]);
  if (open > 0) ellipse(cx, faceCy + 74 * s, 24 * s, Math.max(1, open / 2), o.teeth ? [240, 240, 232] : [70, 20, 25]);
  if (o.sunglasses) { ellipse(cx - 40 * s, faceCy - 30 * s, 34 * s, 22 * s, [28, 28, 32]); ellipse(cx + 40 * s, faceCy - 30 * s, 34 * s, 22 * s, [28, 28, 32]); }
  if (o.mask) {
    for (let y = Math.floor(faceCy + 20 * s); y <= chin; y++)
      for (let x = Math.floor(cx - faceRx); x <= cx + faceRx; x++)
        if (((x - cx) / faceRx) ** 2 + ((y - faceCy) / faceRy) ** 2 <= 1) set(x, y, o.mask);
  }

  if (o.grayscale) {
    for (let i = 0; i < d.length; i += 4) {
      const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      d[i] = d[i + 1] = d[i + 2] = g;
    }
  }
  if (o.moire) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, v = 18 * Math.sin((2 * Math.PI * x) / 4);
      d[i] += v; d[i + 1] += v; d[i + 2] += v;
    }
  }
  if (o.darkFrame) {
    const b = Math.round(Math.min(W, H) * 0.03);
    rect(0, 0, W, b, [10, 10, 12]); rect(0, 0, b, H, [10, 10, 12]); rect(W - b, 0, W, H, [10, 10, 12]);
  }

  // Kotak wajah kira-kira seperti keluaran detektor: alis sampai dagu.
  const box: Rect = { x: cx - faceRx * 0.95, y: faceCy - faceRy * 0.65, w: faceRx * 1.9, h: faceRy * 1.65 };
  const landmarks = o.noLandmarks ? undefined : synthLandmarks(cx, faceCy, faceRx, faceRy, s, o);
  return { img, face: { box, score: 0.9, landmarks }, headTop, chin };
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
