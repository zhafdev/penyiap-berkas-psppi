import { levenshtein } from './text';

export interface YMD { y: number; m: number; d: number }

export const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const MONTH_EN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const ALIAS: Record<string, number> = { pebruari: 2, nopember: 11, agustus: 8, agt: 8, ags: 8, okt: 10, des: 12, jan: 1, feb: 2, mar: 3, mrt: 3, apr: 4, jun: 6, jul: 7, sep: 9, nov: 11 };

export const validYMD = ({ y, m, d }: YMD) => {
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
};

/** Nama bulan (Indonesia/Inggris, toleran salah baca OCR) → 1–12, atau 0. */
export function monthFromWord(w: string): number {
  const s = w.toLowerCase().replace(/[^a-z]/g, '');
  if (!s) return 0;
  if (ALIAS[s]) return ALIAS[s];
  const ix = BULAN.findIndex((b) => b.toLowerCase() === s);
  if (ix >= 0) return ix + 1;
  const en = MONTH_EN.indexOf(s);
  if (en >= 0) return en + 1;
  // Toleransi: 1 huruf untuk nama ≤ 5 huruf, 2 huruf untuk yang lebih panjang.
  let best = 0, bestD = 99;
  [...BULAN.map((b) => b.toLowerCase()), ...MONTH_EN].forEach((name, i) => {
    const dist = levenshtein(s, name);
    const tol = name.length <= 5 ? 1 : 2;
    if (dist <= tol && dist < bestD) { bestD = dist; best = (i % 12) + 1; }
  });
  return best;
}

/**
 * Mengurai tanggal dari teks bebas: "1 Maret 1985", "01-03-1985", "01/03/1985", "1985-03-01".
 * Mengembalikan tanggal pertama yang valid.
 */
export function parseDate(text: string): YMD | null {
  const t = text.replace(/[Oo](?=\d)|(?<=\d)[Oo]/g, '0');
  let m = t.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (m) { const r = { y: +m[1], m: +m[2], d: +m[3] }; if (validYMD(r)) return r; }
  m = t.match(/\b(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{4})\b/);
  if (m) { const r = { y: +m[3], m: +m[2], d: +m[1] }; if (validYMD(r)) return r; }
  const re = /\b(\d{1,2})\s+([A-Za-z]{3,10})\.?\s+(\d{4})\b/g;
  for (let x = re.exec(t); x; x = re.exec(t)) {
    const r = { y: +x[3], m: monthFromWord(x[2]), d: +x[1] };
    if (r.m && validYMD(r)) return r;
  }
  // Format Inggris: "March 1, 1985"
  const en = /\b([A-Za-z]{3,10})\.?\s+(\d{1,2}),?\s+(\d{4})\b/g;
  for (let x = en.exec(t); x; x = en.exec(t)) {
    const r = { y: +x[3], m: monthFromWord(x[1]), d: +x[2] };
    if (r.m && validYMD(r)) return r;
  }
  return null;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const fmtShort = (d: YMD) => `${pad(d.d)}-${pad(d.m)}-${d.y}`;
export const fmtLong = (d: YMD) => `${d.d} ${BULAN[d.m - 1]} ${d.y}`;
export const toIso = (d: YMD) => `${d.y}-${pad(d.m)}-${pad(d.d)}`;
export const fromIso = (s: string): YMD | null => {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const r = { y: +m[1], m: +m[2], d: +m[3] };
  return validYMD(r) ? r : null;
};
export const sameDate = (a: YMD | null, b: YMD | null) => !!a && !!b && a.y === b.y && a.m === b.m && a.d === b.d;
