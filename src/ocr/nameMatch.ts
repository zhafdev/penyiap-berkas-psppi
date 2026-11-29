import { isAllCaps, levenshtein, normQuotes, squash } from '../biodata/text';
import { unionBox, type Extracted, type OcrLine, type OcrWord } from './types';

/**
 * Nama diambil dari KTP (baris berlabel "Nama" mudah dikenali), lalu dicari di ijazah S1:
 * rangkaian kata di ijazah yang paling mirip dengan nama KTP dipakai sebagai acuan,
 * lengkap dengan format penulisannya di ijazah (huruf besar/kecil, spasi, apostrof, gelar).
 */
export interface NameMatch {
  /** Nama sebagaimana terbaca di KTP. */
  ktp: string;
  /** Teks di ijazah yang cocok, ditulis persis seperti di ijazah (tanpa tanda baca sisa OCR). */
  found: Extracted | null;
  /** Kemiripan 0–1 antara nama KTP dan teks ijazah (huruf saja, tanpa spasi). */
  sim: number;
  /** Sama huruf demi huruf dengan KTP (tanpa membedakan huruf besar/kecil). */
  same: boolean;
  /** Gelar yang mengikuti nama di ijazah, misalnya "S.T.". */
  gelar: string;
  /** Catatan format penulisan nama di ijazah. */
  format: string[];
}

/** Kemiripan minimum agar teks ijazah dianggap nama yang sama dengan KTP. */
export const NAME_MATCH_MIN = 0.78;

/** Angka yang terselip di kata (salah baca OCR) dikembalikan ke huruf yang mirip: "1SKANDAR" → "ISKANDAR". */
const DIGIT_UP: Record<string, string> = { '0': 'O', '1': 'I', '2': 'Z', '4': 'A', '5': 'S', '6': 'G', '7': 'T', '8': 'B' };
const DIGIT_LO: Record<string, string> = { '0': 'o', '1': 'l', '2': 'z', '4': 'a', '5': 's', '6': 'g', '7': 't', '8': 'b' };
function letterize(w: string): string {
  if (!/\p{L}/u.test(w) || !/\d/.test(w)) return w;
  const upper = w.replace(/[^\p{L}]/gu, '') === w.replace(/[^\p{L}]/gu, '').toUpperCase();
  return w.replace(/\d/g, (d) => (upper ? DIGIT_UP : DIGIT_LO)[d] ?? '');
}
const compact = (s: string) => normQuotes(letterize(s)).toLowerCase().replace(/[^\p{L}]/gu, '');
const cleanWord = (s: string) => letterize(s).replace(/[^\p{L}'’.\-]/gu, '');
const trimEdge = (s: string) => s.replace(/^[^\p{L}]+/u, '').replace(/[^\p{L}']+$/u, '');

interface W { w: OcrWord; line: number; idx: number }

export function findNameInIjazah(ktpName: string, lines: OcrLine[]): NameMatch {
  const ktp = squash(ktpName);
  const target = compact(ktp);
  const n = ktp.split(' ').filter(Boolean).length;
  const empty: NameMatch = { ktp, found: null, sim: 0, same: false, gelar: '', format: [] };
  if (target.length < 3 || !n) return empty;

  const words: W[] = [];
  lines.forEach((l, li) => l.words.forEach((w, wi) => { if (compact(w.text)) words.push({ w, line: li, idx: wi }); }));

  let best: { a: number; b: number; sim: number } | null = null;
  for (let len = Math.max(1, n - 2); len <= n + 2; len++) {
    for (let a = 0; a + len <= words.length; a++) {
      const win = words.slice(a, a + len);
      // Nama boleh terpotong ke baris berikutnya, tetapi tidak melompati baris.
      if (win[win.length - 1].line - win[0].line > 1) continue;
      const c = win.map((x) => compact(x.w.text)).join('');
      if (Math.abs(c.length - target.length) > Math.max(2, target.length * 0.3)) continue;
      const sim = 1 - levenshtein(c, target) / Math.max(c.length, target.length);
      // Kata pertama dan terakhir harus ikut mirip, supaya tidak mengambil potongan kalimat lain.
      const edgeOk = compact(win[0].w.text)[0] === target[0] || sim > 0.9;
      if (!edgeOk) continue;
      if (!best || sim > best.sim + 1e-9 || (Math.abs(sim - best.sim) < 1e-9 && len === n)) best = { a, b: a + len, sim };
    }
  }
  if (!best || best.sim < NAME_MATCH_MIN) return { ...empty, sim: best?.sim ?? 0 };

  const win = words.slice(best.a, best.b);
  const raw = trimEdge(win.map((x) => cleanWord(x.w.text)).filter(Boolean).join(' ')).replace(/\s+([.\-])/g, '$1');
  const conf = win.reduce((s, x) => s + x.w.conf, 0) / win.length;
  const found: Extracted = { value: raw, conf, bbox: unionBox(win.map((x) => x.w.bbox)) };

  // Gelar setelah nama pada baris yang sama: ", S.T." atau "S.T., M.T."
  const last = win[win.length - 1];
  const rest = lines[last.line].words.slice(last.idx + 1).map((w) => w.text).join(' ');
  const g = rest.match(/^\s*,?\s*((?:[A-Z][A-Za-z]{0,4}\.\s*){1,4}(?:,\s*(?:[A-Z][A-Za-z]{0,4}\.\s*){1,4})*)/);
  const lastRaw = last.w.text;
  const gelar = g && (/^\s*,/.test(rest) || /,$/.test(lastRaw) || /\./.test(g[1])) ? squash(g[1]).replace(/,$/, '') : '';

  const format: string[] = [];
  if (isAllCaps(raw)) format.push('Di ijazah ditulis huruf kapital semua');
  else if (raw === raw.toLowerCase()) format.push('Di ijazah ditulis huruf kecil semua');
  else format.push('Huruf besar/kecil mengikuti ijazah');
  if (/'/.test(normQuotes(raw))) format.push('Memakai apostrof');
  if (/-/.test(raw)) format.push('Memakai tanda hubung');
  if (gelar) format.push(`Diikuti gelar "${gelar}" (gelar tidak ditulis di SIMASTER)`);

  const same = compact(raw) === target && normQuotes(raw).toLowerCase().replace(/\s+/g, ' ') === normQuotes(ktp).toLowerCase();
  return { ktp, found, sim: best.sim, same, gelar, format };
}
