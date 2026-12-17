import type { YMD } from '../biodata/dates';
import { squash, titleCase } from '../biodata/text';
import type { OcrWord } from './types';

// ---------------------------------------------------------------- voting digit

/** Satu kali baca deretan angka (misalnya NIK pada satu skala). */
export interface DigitRead { digits: string; conf: number; weight?: number }

export interface DigitVote {
  value: string;
  /** Kandidat per posisi dengan bobot suaranya. */
  candidates: Map<string, number>[];
  /** Semua bacaan utama sepakat di setiap posisi. */
  agree: boolean;
  /** Rata-rata porsi suara pemenang per posisi (0–1). */
  agreement: number;
  /** Rata-rata keyakinan OCR bacaan yang dipakai (0–100). */
  ocrConf: number;
  /** Jumlah bacaan utama (bobot 1) dengan panjang yang benar. */
  n: number;
}

/**
 * Voting per digit dari beberapa bacaan dengan panjang `len`. Bacaan berbobot < 1 (misalnya pass
 * pertama) hanya menambah kandidat dan memecah seri, tidak ikut menentukan kesepakatan.
 */
export function voteDigits(reads: DigitRead[], len: number): DigitVote | null {
  const ok = reads.filter((r) => r.digits.length === len);
  const main = ok.filter((r) => (r.weight ?? 1) >= 1);
  if (!main.length) return null;
  const candidates = Array.from({ length: len }, () => new Map<string, number>());
  for (const r of ok) for (let i = 0; i < len; i++) {
    const m = candidates[i];
    m.set(r.digits[i], (m.get(r.digits[i]) ?? 0) + (r.weight ?? 1));
  }
  let value = '', share = 0;
  for (const m of candidates) {
    const [d, w] = [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    const total = [...m.values()].reduce((a, b) => a + b, 0);
    value += d; share += w / total;
  }
  const agree = main.length >= 2 && main.every((r) => r.digits === main[0].digits);
  const ocrConf = main.reduce((a, r) => a + r.conf, 0) / main.length;
  return { value, candidates, agree, agreement: share / len, ocrConf, n: main.length };
}

/** Keyakinan dari kesepakatan voting dan keyakinan OCR; bacaan yang konsisten tidak pernah 0%. */
export const voteConf = (v: DigitVote) => Math.round(Math.max(0, Math.min(100, 60 * v.agreement + 0.4 * v.ocrConf)));

// ---------------------------------------------------------------- NIK

/** Tanggal pada NIK: DDMMYY di digit 7–12, tanggal +40 untuk perempuan. */
const nikDateMatches = (nik: string, b: YMD) => {
  const dd = +nik.slice(6, 8), mm = +nik.slice(8, 10), yy = +nik.slice(10, 12);
  return (dd === b.d || dd === b.d + 40) && mm === b.m && yy === b.y % 100;
};

export interface NikDecision { value: string; conf: number; review: boolean; reason?: string }

/**
 * NIK dari beberapa bacaan. Tanggal lahir hanya dipakai untuk memilih di antara digit yang
 * benar-benar muncul pada bacaan; digit tidak pernah diganti hanya supaya cocok dengan tanggal lahir.
 */
export function decideNik(reads: DigitRead[], birth: YMD | null): NikDecision | null {
  const v = voteDigits(reads, 16);
  if (!v) return null;
  let value = v.value;
  let reason: string | undefined;
  if (birth && !nikDateMatches(value, birth)) {
    // Coba kombinasi kandidat yang teramati pada posisi tanggal (7–12) saja.
    const pos = [6, 7, 8, 9, 10, 11];
    const opts = pos.map((i) => [...v.candidates[i].keys()]);
    let found: string | null = null;
    const walk = (k: number, acc: string[]) => {
      if (found) return;
      if (k === pos.length) {
        const cand = value.slice(0, 6) + acc.join('') + value.slice(12);
        if (nikDateMatches(cand, birth)) found = cand;
        return;
      }
      for (const d of opts[k]) walk(k + 1, [...acc, d]);
    };
    walk(0, []);
    if (found) value = found;
    else reason = 'Tanggal di NIK tidak cocok dengan tanggal lahir dan tidak ada bacaan lain yang cocok';
  }
  const review = !v.agree || !!reason || value !== v.value;
  if (!v.agree && !reason) reason = v.n < 2 ? 'NIK hanya terbaca sekali' : 'Beberapa bacaan NIK tidak sepakat';
  return { value, conf: voteConf(v), review, reason };
}

// ---------------------------------------------------------------- RT/RW

/** "001/009", "1/9", "001 009", atau "001009" menjadi ["001", "009"]. */
export function parseRtRw(s: string): [string, string] | null {
  const t = s.replace(/[^\d/]/g, ' ').trim();
  let m = t.match(/(\d{1,3})\s*\/+\s*(\d{1,3})/);
  if (!m) m = t.replace(/\s+/g, '').match(/^(\d{3})(\d{3})$/);
  // Garis miring sering terbaca 7 atau 1: "0017009" → 001/009.
  if (!m) m = t.replace(/\s+/g, '').match(/^(\d{3})[71](\d{3})$/);
  if (!m) m = t.match(/^(\d{1,3})\s+(\d{1,3})$/);
  return m ? [m[1].padStart(3, '0'), m[2].padStart(3, '0')] : null;
}

export function decideRtRw(reads: { text: string; conf: number; weight?: number }[]): { rt: string; rw: string; conf: number; review: boolean } | null {
  const digits = reads.map((r) => ({ p: parseRtRw(r.text), conf: r.conf, weight: r.weight }))
    .filter((r) => r.p).map((r) => ({ digits: r.p!.join(''), conf: r.conf, weight: r.weight }));
  const v = voteDigits(digits, 6);
  if (!v) return null;
  return { rt: v.value.slice(0, 3), rw: v.value.slice(3), conf: voteConf(v), review: !v.agree };
}

// ---------------------------------------------------------------- sampah pada nilai

/** Kata pendek yang sah di alamat (jangan dibuang walaupun keyakinannya rendah). */
const LEGIT_SHORT = /^(KP|NO|RT|RW|JL|JLN|GG|DS|DSN|BLOK|BLK|KM|LK|[0-9]{1,4}[A-Z]?|[A-Z][0-9]{1,3}|[IVX]{1,4})$/i;
/** Token tanpa huruf atau angka sama sekali: | = _ ~ dan sejenisnya. */
const symbolOnly = (t: string) => !/[\p{L}\p{N}]/u.test(t);
/** Karakter yang wajar dalam nilai KTP. */
const tidy = (t: string) => t.replace(/[^\p{L}\p{N}.,'/\-]/gu, '');

const DIGIT_AS_LETTER: Record<string, string> = { '0': 'O', '1': 'I', '2': 'Z', '4': 'A', '5': 'S', '6': 'G', '7': 'T', '8': 'B', '!': 'I', '|': 'I' };
/**
 * Angka atau simbol yang terselip di kata huruf (salah baca OCR) dikembalikan ke huruf yang mirip:
 * "C18ODAS" → "CIBODAS", "SUKAJAD!" → "SUKAJADI". Hanya untuk kata yang sebagian besar huruf
 * (paling sedikit 3 huruf), sehingga nomor seperti "12A", "A2", atau "KM5" tidak berubah.
 */
export function letterFix(t: string): string {
  const nL = (t.match(/\p{L}/gu) ?? []).length;
  const odd = (t.match(/[0-9!|]/g) ?? []).length;
  if (nL < 3 || !odd || odd * 2 > nL) return t;
  const up = t.replace(/[^\p{L}]/gu, '') === t.replace(/[^\p{L}]/gu, '').toUpperCase();
  return t.replace(/[0-9!|]/g, (c) => { const L = DIGIT_AS_LETTER[c] ?? ''; return up ? L : L.toLowerCase(); });
}

/**
 * Menyaring kata hasil OCR pada area nilai. Dibuang: kata di area pas foto (melewati batas kanan),
 * token simbol saja, kata yang terpisah jauh dari kata sebelumnya (sisa motif latar), kata yang
 * tingginya tidak wajar dibanding barisnya, dan kata sangat pendek berkeyakinan sangat rendah
 * yang bukan singkatan alamat yang dikenal.
 */
export function cleanValueWords(words: OcrWord[], o: { rightLimit: number; lineH: number; valueLeft?: number }): OcrWord[] {
  const h = o.lineH;
  // Kelompokkan per baris tulisan (berdasarkan pusat vertikal).
  const sorted = [...words].sort((a, b) => (a.bbox.y0 + a.bbox.y1) - (b.bbox.y0 + b.bbox.y1));
  const lines: OcrWord[][] = [];
  for (const w of sorted) {
    const cy = (w.bbox.y0 + w.bbox.y1) / 2;
    const ln = lines.find((l) => Math.abs(cy - (l[0].bbox.y0 + l[0].bbox.y1) / 2) < 0.5 * h);
    if (ln) ln.push(w); else lines.push([w]);
  }
  const out: OcrWord[] = [];
  for (const ln of lines) {
    ln.sort((a, b) => a.bbox.x0 - b.bbox.x0);
    const hs = ln.filter((w) => !symbolOnly(w.text)).map((w) => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b);
    const mh = hs.length ? hs[hs.length >> 1] : h;
    let prevX1: number | null = null;
    const kept: OcrWord[] = [];
    for (const w of ln) {
      const t = tidy(letterFix(w.text));
      const wh = w.bbox.y1 - w.bbox.y0;
      if ((w.bbox.x0 + w.bbox.x1) / 2 > o.rightLimit) break; // area pas foto dan sesudahnya
      if (symbolOnly(w.text) || !t) continue;
      if (wh > 1.8 * mh || wh < 0.45 * mh) continue;
      if (prevX1 !== null && w.bbox.x0 - prevX1 > 1.6 * mh) break; // terpisah jauh: sisa motif
      if (prevX1 === null && o.valueLeft !== undefined && w.bbox.x0 - o.valueLeft > 2.5 * mh) break; // baris tanpa nilai di awal kolom
      const core = t.replace(/[.,'/\-]/g, '');
      // Sisa titik dua di awal kolom nilai (sering terbaca "7", "1", atau "i").
      if (prevX1 === null && o.valueLeft !== undefined && core.length <= 1 && w.bbox.x1 < o.valueLeft + 0.3 * mh) continue;
      if (core.length <= 2 && w.conf < 30 && !LEGIT_SHORT.test(core)) continue;
      kept.push({ ...w, text: t });
      prevX1 = w.bbox.x1;
    }
    out.push(...kept);
  }
  return out;
}

// ---------------------------------------------------------------- format alamat

const ABBR: Record<string, string> = { KP: 'Kp.', JLN: 'Jln.', JL: 'Jl.', GG: 'Gg.', DSN: 'Dsn.', DS: 'Ds.', PERUM: 'Perum.' };
const ROMAN = /^(?=[IVX])X{0,3}(IX|IV|V?I{0,3})$/i;

/**
 * Satu bagian alamat dalam title case. Singkatan di awal kata dirapikan ("KP.CUKANG",
 * "KP. CUKANG", "KP CUKANG" → "Kp. Cukang"; juga Jl., Gg., Dsn., Ds., Perum.).
 * RT, RW, angka Romawi, dan nomor berhuruf (12A) tetap kapital.
 */
export function formatAlamatPart(raw: string): string {
  let s = squash(raw.replace(/\s*,\s*$/, ''));
  if (!s) return '';
  // Pemisah setelah singkatan bisa terbaca titik, koma, titik dua, atau titik tengah ("KP,CUKANG").
  s = s.replace(/(^|[^\p{L}\p{N}])(KP|JLN|JL|GG|DSN|DS|PERUM)(?:\s*[^\p{L}\p{N}\s]\s*|\s+)(?=[\p{L}\p{N}])/giu,
    (_m, pre: string, a: string) => `${pre}${ABBR[a.toUpperCase()]} `);
  s = titleCase(s).replace(/\s+\./g, '.');
  return s.split(' ').map((w) => {
    const core = w.replace(/[.,]$/, '');
    if (/^(rt|rw)$/i.test(core)) return w.toUpperCase();
    if (ROMAN.test(core) && core.length <= 4 && core.toUpperCase() !== 'DI') return w.toUpperCase();
    if (/^\d+\p{L}{1,2}$/u.test(core)) return w.toUpperCase();
    return w;
  }).join(' ');
}

/**
 * Alamat satu baris dari empat baris KTP saja: Alamat, RT/RW, Kel/Desa, Kecamatan.
 * Kabupaten/kota dan provinsi dari kop KTP tidak ditambahkan. Bagian yang tidak terbaca dilewati.
 */
export function formatAlamat(p: { alamat?: string; rt?: string; rw?: string; kelDesa?: string; kecamatan?: string }): string {
  const rtrw = p.rt && p.rw ? `RT ${p.rt.padStart(3, '0')}/RW ${p.rw.padStart(3, '0')}` : '';
  return [p.alamat ? formatAlamatPart(p.alamat) : '', rtrw, p.kelDesa ? formatAlamatPart(p.kelDesa) : '', p.kecamatan ? formatAlamatPart(p.kecamatan) : '']
    .filter(Boolean).join(', ');
}

// ---------------------------------------------------------------- konsensus teks

/**
 * Teks yang paling banyak disepakati dari beberapa bacaan (varian skala dan kontras) satu baris.
 * Seri diputuskan dengan jumlah keyakinan OCR. Bacaan kosong diabaikan.
 */
export function pickText<T extends { text: string; conf: number }>(reads: T[]): (T & { votes: number; of: number }) | null {
  const ok = reads.filter((r) => r.text.trim());
  if (!ok.length) return null;
  const key = (s: string) => s.toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
  const groups = new Map<string, { best: T; votes: number; conf: number }>();
  for (const r of ok) {
    const k = key(r.text);
    const g = groups.get(k);
    if (!g) groups.set(k, { best: r, votes: 1, conf: r.conf });
    else { g.votes++; g.conf += r.conf; if (r.conf > g.best.conf) g.best = r; }
  }
  const win = [...groups.values()].sort((a, b) => b.votes - a.votes || b.conf - a.conf)[0];
  return { ...win.best, votes: win.votes, of: ok.length };
}
