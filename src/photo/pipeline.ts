import type { PhotoRules } from '../rules';
import { bgStats, borderLightFrac, cornerHex, erode, floodBg, whitenAndFeather, type BgStats, type Protect } from './background';
import { measureAttire, type AttireMeasures } from './attire';
import { measureFace, type FaceMeasures } from './faceChecks';
import { jawWidth, LM, pointInPolygon } from './landmarks';
import { darkBorderSides, meanSaturation, moireScore, sharpness } from './metrics';
import type { Face, Img, ProtectBox, Pt, Rect } from './types';

/** Memotong `rect` (koordinat gambar sumber, boleh keluar batas) dan menskalakan ke outW×outH. Area di luar sumber diisi putih. */
export type CropScale = (rect: Rect, outW: number, outH: number) => Img;

export interface Geometry {
  /** Kotak wajah di gambar hasil. */
  face: Rect;
  /** Garis puncak kepala, dagu, dan titik tengah (y) di gambar hasil. */
  headTop: number;
  chin: number;
  outW: number;
  outH: number;
  /** Potongan dalam koordinat gambar kerja sumber. */
  crop: Rect;
  /** Kotak wajah di gambar sumber. */
  srcFace: Rect;
  /** 68 landmark di gambar hasil (kosong jika tidak ada). */
  landmarks: Pt[];
}

export interface Measures {
  faceCount: number;
  srcW: number;
  srcH: number;
  origW: number;
  origH: number;
  tolerance: number;
  borderLight: number;
  bgNearWhite: boolean;
  cornerHex: string;
  bgBefore: BgStats;
  headTopEstimated: boolean;
  ratioBefore: number;
  ratioAfter: number;
  /** Kekurangan gambar di bawah potongan, relatif tinggi sumber (>0 berarti badan kurang). */
  padBottom: number;
  padTop: number;
  shouldersInside: boolean;
  topMargin: number;
  sharpness: number;
  /** Rata-rata saturasi HSV wajah (0–1). */
  saturation: number;
  moire: number;
  /** Jumlah sisi atas/kiri-atas/kanan-atas yang gelap rata (indikasi bingkai layar/scan). */
  darkBorders: number;
  /** Ada landmark; jika tidak, pemeriksaan pakaian/wajah menjadi "Cek sendiri". */
  hasLandmarks: boolean;
  /** Titik tengah foto memakai landmark bibir–dagu (true) atau perkiraan dari kotak wajah. */
  anchorFromLandmarks: boolean;
  face: FaceMeasures | null;
  attire: AttireMeasures | null;
  featheredPx: number;
  /**
   * Bagian latar yang masih abu-abu (misalnya bayangan di belakang kepala): piksel yang ikut latar pada
   * toleransi longgar tetapi tidak pada toleransi aktif, di luar elips kepala dan di atas dagu.
   * Dinyatakan relatif terhadap luas latar.
   */
  bgResidualFrac: number;
}

export interface Prepared {
  out: Img;
  /** Mask latar pada gambar hasil (1 = latar). */
  mask: Uint8Array;
  geo: Geometry;
  m: Measures;
}

/**
 * Area wajah yang tidak boleh ikut diputihkan. Mengikuti kontur wajah, bukan kotak deteksi:
 * kotak membuat latar di pojok samping rahang ikut terlindungi sehingga tetap abu-abu.
 * - Dengan landmark: poligon rahang (0–16) ditutup oleh alis (26→17) yang digeser ke atas (dahi).
 * - Tanpa landmark: elips di dalam kotak pelindung.
 */
export function faceProtect(f: Rect, lm: Pt[] | null, pb: PhotoRules['background']['protectBox']): Protect {
  if (lm && lm.length === 68) {
    const up = jawWidth(lm) * 0.25;
    const poly: Pt[] = [...lm.slice(0, 17), ...lm.slice(17, 27).reverse().map((p) => ({ x: p.x, y: p.y - up }))];
    const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
    const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
    return (x, y) => x >= bx0 && x <= bx1 && y >= by0 && y <= by1 && pointInPolygon(x, y, poly);
  }
  const b: ProtectBox = { x0: f.x + f.w * pb.x0, x1: f.x + f.w * pb.x1, y0: f.y + f.h * pb.y0, y1: f.y + f.h * pb.y1 };
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, rx = (b.x1 - b.x0) / 2 || 1, ry = (b.y1 - b.y0) / 2 || 1;
  return (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
}

/** Baris teratas (dalam rentang kolom) yang berisi cukup piksel non-latar; -1 jika tidak ada sebelum `yMax`. */
export function findHeadTop(mask: Uint8Array, W: number, x0: number, x1: number, yMax: number, minFrac = 0.3): number {
  x0 = Math.max(0, Math.round(x0)); x1 = Math.min(W, Math.round(x1));
  for (let y = 0; y < yMax; y++) {
    let fg = 0;
    for (let x = x0; x < x1; x++) if (!mask[y * W + x]) fg++;
    if (fg > (x1 - x0) * minFrac) return y;
  }
  return -1;
}

/** Lihat `Measures.bgResidualFrac`. Dihitung sebelum pemutihan. */
export function residualFrac(out: Img, mask: Uint8Array, fo: Rect, headTop: number, chin: number, R: PhotoRules, protect: Protect): number {
  const bg = R.background, rs = bg.residual;
  const loose = floodBg(out, Math.max(rs.looseTolerance, 0), protect, bg.seedSidesTo);
  const W = out.width;
  const cx = fo.x + fo.w / 2, cy = (headTop + chin) / 2;
  const ax = rs.headEllipseX * fo.w, ay = rs.headEllipseY * (chin - headTop);
  const yMax = Math.min(out.height, Math.floor(chin));
  let res = 0, n = 0;
  for (let p = 0; p < mask.length; p++) if (mask[p]) n++;
  for (let y = 0; y < yMax; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (!loose[p] || mask[p]) continue;
      const dx = (x - cx) / ax, dy = (y - cy) / ay;
      if (dx * dx + dy * dy <= 1) continue;
      res++;
    }
  }
  return n ? res / n : 0;
}

/**
 * Langkah 1b, bagian pertama: pemutihan latar dan potong 3:4.
 * Murni (tanpa DOM) kecuali `cropScale`, sehingga bisa diuji di Node dengan wajah yang disuntikkan.
 */
export function prepare(src: Img, faces: Face[], origW: number, origH: number, tol: number, R: PhotoRules, cropScale: CropScale): Prepared | null {
  if (!faces.length) return null;
  const W = src.width, H = src.height;
  const f = faces[0].box;
  const bg = R.background;

  const lm = faces[0].landmarks && faces[0].landmarks.length === 68 ? faces[0].landmarks : null;

  // 1. Mask latar di sumber: dipakai untuk menemukan puncak kepala dan menilai latar asli.
  const m0 = floodBg(src, tol, faceProtect(f, lm, bg.protectBox), bg.seedSidesTo);
  const bgBefore = bgStats(src, m0);
  const borderLight = borderLightFrac(m0, W);
  const bgNearWhite = borderLight >= bg.borderLightMin;

  let headTop = bgNearWhite ? findHeadTop(m0, W, f.x + f.w * 0.3, f.x + f.w * 0.7, Math.floor(f.y)) : -1;
  const headTopEstimated = headTop < 0;
  if (headTopEstimated) headTop = Math.max(0, f.y - f.h * R.face.headTopFallback);
  const chin = lm ? lm[LM.chin].y : f.y + f.h;
  const headH = chin - headTop;
  const ratioBefore = headH / H;

  // 2. Potong 3:4 supaya kepala–dagu = target, titik tengah di antara bibir dan dagu.
  const Hc = headH / R.face.target, Wc = (Hc * R.aspect.w) / R.aspect.h;
  const cx = f.x + f.w / 2;
  // Titik tengah foto: tengah antara bibir bawah dan dagu (landmark); tanpa landmark, perkiraan dari tinggi kepala.
  const anchorY = lm ? (lm[LM.lowerLipBottom].y + lm[LM.chin].y) / 2 : headTop + R.face.anchorInHead * headH;
  const crop: Rect = { x: cx - Wc / 2, y: anchorY - 0.5 * Hc, w: Wc, h: Hc };
  const padBottom = (crop.y + crop.h - H) / H;
  const padTop = -crop.y / H;

  const OW = R.output.w, OH = R.output.h;
  const out = cropScale(crop, OW, OH);
  const sx = OW / crop.w;
  const fo: Rect = { x: (f.x - crop.x) * sx, y: (f.y - crop.y) * sx, w: f.w * sx, h: f.h * sx };

  const lmOut: Pt[] = lm ? lm.map((q) => ({ x: (q.x - crop.x) * sx, y: (q.y - crop.y) * sx })) : [];

  // 3. Mask latar di hasil, lalu putihkan dan haluskan tepi.
  const protectOut = faceProtect(fo, lm ? lmOut : null, bg.protectBox);
  const m1 = floodBg(out, tol, protectOut, bg.seedSidesTo);
  const bgResidualFrac = residualFrac(out, m1, fo, (headTop - crop.y) * sx, (chin - crop.y) * sx, R, protectOut);
  const featheredPx = whitenAndFeather(out, m1, tol, bg.featherTolFactor);

  // 4. Ukur ulang di gambar hasil (bukan sekadar mengandalkan rumus potong).
  const chinOut = (chin - crop.y) * sx;
  let headTopOut = bgNearWhite ? findHeadTop(m1, OW, fo.x + fo.w * 0.3, fo.x + fo.w * 0.7, Math.floor(fo.y)) : -1;
  if (headTopOut < 0) headTopOut = (headTop - crop.y) * sx;
  const ratioAfter = (chinOut - headTopOut) / OH;

  // Bahu: di baris bawah, tepi kiri dan kanan harus latar. Jika potongan melewati sisi sumber,
  // periksa juga bahwa sumber di tepi itu memang latar (bukan badan yang terpotong oleh bingkai asli).
  const sh = R.shoulders;
  const rowY = Math.round(OH * sh.rowY);
  const band = Math.round(OW * sh.edgeBand);
  let leftBg = 0, rightBg = 0;
  for (let x = 0; x < band; x++) {
    if (m1[rowY * OW + x]) leftBg++;
    if (m1[rowY * OW + OW - 1 - x]) rightBg++;
  }
  let shouldersInside = leftBg > OW * sh.minBgFrac && rightBg > OW * sh.minBgFrac;
  const srcRow = Math.min(H - 1, Math.max(0, Math.round(crop.y + rowY / sx)));
  if (crop.x < 0 && !m0[srcRow * W]) shouldersInside = false;
  if (crop.x + crop.w > W && !m0[srcRow * W + W - 1]) shouldersInside = false;

  let topRow = 0;
  outer: for (let y = 0; y < OH; y++) {
    for (let x = Math.round(OW * 0.3); x < OW * 0.7; x += 2) if (!m1[y * OW + x]) { topRow = y; break outer; }
  }

  return {
    out,
    mask: m1,
    geo: { face: fo, headTop: headTopOut, chin: chinOut, outW: OW, outH: OH, crop, srcFace: f, landmarks: lmOut },
    m: {
      faceCount: faces.length, srcW: W, srcH: H, origW, origH, tolerance: tol,
      borderLight, bgNearWhite, cornerHex: cornerHex(src), bgBefore, headTopEstimated,
      ratioBefore, ratioAfter, padBottom, padTop, shouldersInside, topMargin: topRow / OH,
      sharpness: sharpness(src, f), saturation: meanSaturation(src, f),
      moire: moireScore(src, f, R.quality.moireLags[0], R.quality.moireLags[1]),
      darkBorders: darkBorderSides(src, R.quality.screenBorder.band, R.quality.screenBorder.maxL, R.quality.screenBorder.maxStd),
      hasLandmarks: !!lm, anchorFromLandmarks: !!lm,
      face: lm ? measureFace(out, lmOut, R) : null,
      attire: lm ? measureAttire(out, m1, lmOut, R) : null,
      featheredPx, bgResidualFrac,
    },
  };
}

export interface Exported {
  bytes: number;
  quality: number;
  /** Fraksi piksel latar (mask dierosi) yang tepat #FFFFFF setelah JPEG di-decode ulang. */
  whiteAfter: number;
  blob: Blob;
}

/** Ekspor JPG ≤ batas: kualitas mulai qStart lalu turun bertahap; decode ulang untuk verifikasi warna latar. */
export async function exportJpeg(
  p: Prepared, R: PhotoRules,
  encode: (img: Img, q: number) => Promise<Blob>,
  decode: (b: Blob) => Promise<Img>,
): Promise<Exported> {
  const j = R.jpeg;
  let q = j.qStart;
  let blob = await encode(p.out, q);
  while (blob.size > R.maxBytes && q - j.qStep >= j.qMin - 1e-9) {
    q = +(q - j.qStep).toFixed(3);
    blob = await encode(p.out, q);
  }
  const back = await decode(blob);
  const st = bgStats(back, erode(p.mask, p.geo.outW, p.geo.outH, R.background.verifyErodePx));
  return { bytes: blob.size, quality: q, whiteAfter: st.whiteFrac, blob };
}

/**
 * Audit "tidak menyunting selain latar": membandingkan gambar hasil (sebelum JPEG) dengan potongan
 * yang sama tanpa pemutihan, di luar mask latar. Pita `bandPx` di tepi mask diabaikan karena memang
 * dihaluskan. `changed` = 0 berarti wajah dan pakaian tidak berubah satu piksel pun.
 */
export function pixelAudit(out: Img, mask: Uint8Array, ref: Img, bandPx = 2): { changed: number; total: number } {
  const W = out.width, H = out.height;
  const fg = new Uint8Array(mask.length);
  for (let p = 0; p < mask.length; p++) fg[p] = mask[p] ? 0 : 1;
  const inner = erode(fg, W, H, bandPx);
  let changed = 0, total = 0;
  for (let p = 0; p < inner.length; p++) {
    if (!inner[p]) continue;
    total++;
    const i = p * 4;
    if (out.data[i] !== ref.data[i] || out.data[i + 1] !== ref.data[i + 1] || out.data[i + 2] !== ref.data[i + 2]) changed++;
  }
  return { changed, total };
}
