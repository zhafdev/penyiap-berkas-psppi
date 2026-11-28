import type { PhotoRules } from '../rules';
import { rgbToLab, type Lab } from './color';
import { jawWidth, LM } from './landmarks';
import { hex, type Img, type Pt, type Rect } from './types';

/** Satu sampel warna ala color picker: median CIELAB dari piksel non-latar di dalam kotak. */
export interface Patch {
  rect: Rect;
  lab: Lab;
  hex: string;
  /** Fraksi piksel kotak yang berada di dalam gambar dan bukan latar. */
  valid: number;
  /** Simpangan baku L*, indikasi motif/garis. */
  stdL: number;
}

export type RegionName = keyof PhotoRules['attire']['regions'];
export type AttireMeasures = Partial<Record<string, Patch>>;

const median = (a: number[]) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

export function samplePatch(img: Img, mask: Uint8Array | null, r: Rect): Patch {
  const { width: W, height: H, data: d } = img;
  const x0 = Math.round(r.x), y0 = Math.round(r.y), x1 = Math.round(r.x + r.w), y1 = Math.round(r.y + r.h);
  const total = Math.max(1, (x1 - x0) * (y1 - y0));
  const step = Math.max(1, Math.floor(Math.sqrt(total / 1500)));
  const L: number[] = [], A: number[] = [], B: number[] = [], R: number[] = [], G: number[] = [], Bl: number[] = [];
  let seen = 0;
  for (let y = y0; y < y1; y += step) {
    for (let x = x0; x < x1; x += step) {
      seen++;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const p = y * W + x;
      if (mask && mask[p]) continue;
      const i = p * 4;
      const lab = rgbToLab(d[i], d[i + 1], d[i + 2]);
      L.push(lab[0]); A.push(lab[1]); B.push(lab[2]);
      R.push(d[i]); G.push(d[i + 1]); Bl.push(d[i + 2]);
    }
  }
  const n = L.length;
  const mL = n ? L.reduce((s, v) => s + v, 0) / n : 0;
  const stdL = n ? Math.sqrt(L.reduce((s, v) => s + (v - mL) ** 2, 0) / n) : 0;
  return {
    rect: r,
    lab: [median(L), median(A), median(B)],
    hex: hex(median(R), median(G), median(Bl)),
    valid: seen ? n / seen : 0,
    stdL,
  };
}

/**
 * Sampel kemeja, dasi, jas, dan jilbab pada gambar hasil, diletakkan relatif terhadap dagu
 * dalam satuan lebar rahang. Kotak ber-`mirror` diambil di kiri dan kanan.
 */
export function measureAttire(img: Img, mask: Uint8Array, lm: Pt[], R: PhotoRules): AttireMeasures {
  const jw = jawWidth(lm);
  const chin = lm[LM.chin];
  const out: AttireMeasures = {};
  for (const [name, g] of Object.entries(R.attire.regions) as [string, { dx: number; dy: number; size?: number; w?: number; h?: number; mirror: boolean }][]) {
    const w = (g.w ?? g.size ?? 0.06) * jw, h = (g.h ?? g.size ?? 0.06) * jw;
    const cy = chin.y + g.dy * jw;
    const xs = g.mirror ? [chin.x - g.dx * jw, chin.x + g.dx * jw] : [chin.x + g.dx * jw];
    xs.forEach((cx, i) => {
      const key = g.mirror ? `${name}${i ? 'R' : 'L'}` : name;
      out[key] = samplePatch(img, mask, { x: cx - w / 2, y: cy - h / 2, w, h });
    });
  }
  return out;
}
