import type { PhotoRules } from '../rules';
import { samplePatch } from './attire';
import { chroma, rgbToLab, type Lab } from './color';
import { dist, LM, mean, mouthOpenRatio, pointInPolygon, pose, slice, type Pose } from './landmarks';
import type { Img, Pt, Rect } from './types';

export interface FaceMeasures extends Pose {
  mouthOpen: number;
  /** Fraksi piksel di dalam bibir dalam yang terang dan pucat (gigi). */
  teethFrac: number;
  /** L* area mata dibagi L* pipi; rendah pada kacamata gelap. */
  eyeDarkRatio: number;
  /** Lab area dagu/bibir atas vs pipi, untuk indikasi masker. */
  lowerLab: Lab;
  cheekLab: Lab;
}

const boxAround = (pts: Pt[], padX: number, padY: number): Rect => {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const w = x1 - x0, h = y1 - y0;
  return { x: x0 - w * padX, y: y0 - h * padY, w: w * (1 + 2 * padX), h: h * (1 + 2 * padY) };
};
const sq = (c: Pt, s: number): Rect => ({ x: c.x - s / 2, y: c.y - s / 2, w: s, h: s });
const avgLab = (a: Lab, b: Lab): Lab => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

export function teethFraction(img: Img, lm: Pt[], R: PhotoRules): number {
  const poly = slice(lm, LM.mouthInner);
  const b = boxAround(poly, 0, 0);
  const { width: W, height: H, data: d } = img;
  let n = 0, t = 0;
  for (let y = Math.max(0, Math.floor(b.y)); y <= Math.min(H - 1, b.y + b.h); y++) {
    for (let x = Math.max(0, Math.floor(b.x)); x <= Math.min(W - 1, b.x + b.w); x++) {
      if (!pointInPolygon(x + 0.5, y + 0.5, poly)) continue;
      n++;
      const i = (y * W + x) * 4;
      const lab = rgbToLab(d[i], d[i + 1], d[i + 2]);
      if (lab[0] >= R.faceChecks.teeth.minL && chroma(lab) <= R.faceChecks.teeth.maxC) t++;
    }
  }
  return n >= 10 ? t / n : 0;
}

/** Ukuran wajah dari landmark pada gambar hasil. Semua berupa indikasi. */
export function measureFace(img: Img, lm: Pt[], R: PhotoRules): FaceMeasures {
  const p = pose(lm);
  const eL = mean(lm, LM.eyeL), eR = mean(lm, LM.eyeR);
  const iod = dist(eL, eR);
  const s = iod * 0.3;
  // Pipi: di bawah mata, di luar hidung.
  const cheekL = samplePatch(img, null, sq({ x: eL.x, y: eL.y + iod * 0.45 }, s));
  const cheekR = samplePatch(img, null, sq({ x: eR.x, y: eR.y + iod * 0.45 }, s));
  const cheekLab = avgLab(cheekL.lab, cheekR.lab);
  // Area lensa kacamata: kotak mata diperlebar.
  const eyeBoxL = samplePatch(img, null, boxAround(slice(lm, LM.eyeL), 0.35, 1.2));
  const eyeBoxR = samplePatch(img, null, boxAround(slice(lm, LM.eyeR), 0.35, 1.2));
  const eyeL = (eyeBoxL.lab[0] + eyeBoxR.lab[0]) / 2;
  // Bagian bawah wajah: bibir atas (antara hidung dan bibir) dan dagu.
  const philtrum = { x: (lm[LM.noseBottom].x + lm[LM.upperLipTop].x) / 2, y: (lm[LM.noseBottom].y + lm[LM.upperLipTop].y) / 2 };
  const chinMid = { x: (lm[LM.lowerLipBottom].x + lm[LM.chin].x) / 2, y: (lm[LM.lowerLipBottom].y + lm[LM.chin].y) / 2 };
  const lower = avgLab(samplePatch(img, null, sq(philtrum, s * 0.6)).lab, samplePatch(img, null, sq(chinMid, s * 0.8)).lab);
  return {
    ...p,
    mouthOpen: mouthOpenRatio(lm),
    teethFrac: teethFraction(img, lm, R),
    eyeDarkRatio: cheekLab[0] > 1 ? eyeL / cheekLab[0] : 1,
    lowerLab: lower,
    cheekLab,
  };
}
