import type { Pt } from './types';

/** Indeks 68 landmark (skema iBUG 300-W, dipakai face-api). */
export const LM = {
  jawLeft: 0, jawRight: 16, chin: 8,
  browL: [17, 21] as const, browR: [22, 26] as const,
  noseTip: 30, noseBottom: 33,
  eyeL: [36, 41] as const, eyeR: [42, 47] as const,
  mouthOuter: [48, 59] as const, mouthInner: [60, 67] as const,
  upperLipTop: 51, lowerLipBottom: 57, innerTop: 62, innerBottom: 66,
};

export const mean = (pts: Pt[], [a, b]: readonly [number, number]): Pt => {
  let x = 0, y = 0;
  for (let i = a; i <= b; i++) { x += pts[i].x; y += pts[i].y; }
  const n = b - a + 1;
  return { x: x / n, y: y / n };
};
export const dist = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y);

export interface Pose {
  /** Kemiringan garis mata, derajat (positif = miring searah jarum jam). */
  rollDeg: number;
  /** Selisih x ujung hidung dari titik tengah mata, dibagi jarak antarmata. */
  yawRatio: number;
  /** Asimetri jarak hidung ke rahang kiri vs kanan (−1..1). */
  jawAsym: number;
}

export function pose(lm: Pt[]): Pose {
  const l = mean(lm, LM.eyeL), r = mean(lm, LM.eyeR);
  const iod = dist(l, r) || 1;
  const mid = { x: (l.x + r.x) / 2, y: (l.y + r.y) / 2 };
  // Proyeksikan hidung ke sumbu mata supaya kemiringan kepala tidak terbaca sebagai menoleh.
  const ux = (r.x - l.x) / iod, uy = (r.y - l.y) / iod;
  const n = lm[LM.noseTip];
  const yaw = ((n.x - mid.x) * ux + (n.y - mid.y) * uy) / iod;
  const dL = dist(n, lm[LM.jawLeft]), dR = dist(n, lm[LM.jawRight]);
  return {
    rollDeg: (Math.atan2(r.y - l.y, r.x - l.x) * 180) / Math.PI,
    yawRatio: yaw,
    jawAsym: (dL - dR) / (dL + dR || 1),
  };
}

/** Bukaan bibir dalam dibagi jarak mata–dagu. */
export function mouthOpenRatio(lm: Pt[]): number {
  const eyes = { x: (mean(lm, LM.eyeL).x + mean(lm, LM.eyeR).x) / 2, y: (mean(lm, LM.eyeL).y + mean(lm, LM.eyeR).y) / 2 };
  const h = dist(eyes, lm[LM.chin]) || 1;
  return dist(lm[LM.innerTop], lm[LM.innerBottom]) / h;
}

export function jawWidth(lm: Pt[]): number {
  return dist(lm[LM.jawLeft], lm[LM.jawRight]);
}

export function pointInPolygon(x: number, y: number, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export const slice = (lm: Pt[], [a, b]: readonly [number, number]) => lm.slice(a, b + 1);
