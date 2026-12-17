import { parseDate, type YMD } from '../biodata/dates';
import { ocrDigits } from '../biodata/fields';
import { levenshtein, squash } from '../biodata/text';
import { colonLike, letters, matchLabel, SKIP, type Label } from './ktpLabels';
import { ktpLayout, type KtpLayout } from './ktpLayout';
import { cleanValueWords, formatAlamat, parseRtRw } from './ktpRefine';
import { unionBox, type Extracted, type OcrLine, type OcrWord } from './types';

/**
 * Parser e-KTP. Minimisasi data: hanya NIK, nama, tempat/tanggal lahir, alamat, dan kewarganegaraan.
 * Baris agama, status perkawinan, pekerjaan, golongan darah, dan jenis kelamin dilewati tanpa disimpan.
 */
export interface KtpData {
  nik?: Extracted;
  nama?: Extracted;
  tempat?: Extracted;
  tanggal?: Extracted<YMD>;
  alamat?: Extracted;
  kewarganegaraan?: Extracted<'WNI' | 'WNA'>;
}

/** Bagian alamat beserta kata asalnya (untuk digabung dengan hasil baca ulang). */
export interface AlamatParts {
  alamat?: { text: string; words: OcrWord[] };
  rtrw?: { rt: string; rw: string; words: OcrWord[] };
  keldesa?: { text: string; words: OcrWord[] };
  kecamatan?: { text: string; words: OcrWord[] };
}

const avg = (ws: OcrWord[]) => (ws.length ? ws.reduce((a, w) => a + w.conf, 0) / ws.length : 0);
const cleanVal = (s: string) => squash(s.replace(/^[\s:;.,\-–]+/, ''));
const joinWords = (ws: OcrWord[]) => cleanVal(ws.map((w) => w.text).join(' '));

interface Val { text: string; words: OcrWord[] }

function valueOf(line: OcrLine, n: number): Val {
  // Kata setelah label; buang token titik dua tersendiri.
  let ws = line.words.slice(n);
  while (ws.length && /^[:;.\-–]+$/.test(ws[0].text)) ws = ws.slice(1);
  // Titik dua yang salah baca menjadi satu karakter ("7", "i", "|") di depan nilai.
  // Inisial kapital ("M. FAJAR") bukan sisa titik dua dan tidak dibuang.
  while (ws.length > 1 && colonLike(ws[0].text)) ws = ws.slice(1);
  return { text: cleanVal(ws.map((w) => w.text).join(' ')), words: ws };
}

const ext = <T>(value: T, ws: OcrWord[], penalty = 0): Extracted<T> =>
  ({ value, conf: Math.max(0, avg(ws) - penalty), bbox: unionBox(ws.map((w) => w.bbox)) });

/** Alamat dari bagian-bagiannya; kotak asal hanya mencakup kata yang dipakai. */
export function alamatFromParts(p: AlamatParts, conf?: number): Extracted | undefined {
  const value = formatAlamat({ alamat: p.alamat?.text, rt: p.rtrw?.rt, rw: p.rtrw?.rw, kelDesa: p.keldesa?.text, kecamatan: p.kecamatan?.text });
  if (!value) return undefined;
  const ws = [p.alamat, p.rtrw, p.keldesa, p.kecamatan].flatMap((v) => v?.words ?? []);
  return { value, conf: conf ?? avg(ws), bbox: unionBox(ws.map((w) => w.bbox)) };
}

export interface KtpParsed { data: KtpData; parts: AlamatParts; layout: KtpLayout | null }

export function parseKtpDetailed(lines: OcrLine[], pageWidth?: number): KtpParsed {
  const out: KtpData = {};
  const layout = ktpLayout(lines, pageWidth);
  // Tanpa geometri kartu, nilai tetap disaring dari simbol dan kata yang terpisah jauh.
  const filt = (ws: OcrWord[], h: number) => cleanValueWords(ws, layout
    ? { rightLimit: layout.rightLimit, lineH: layout.lineH, valueLeft: layout.valueLeft }
    : { rightLimit: Infinity, lineH: h });
  const raw: Partial<Record<'alamat' | 'rtrw' | 'keldesa' | 'kecamatan', Val>> = {};
  let current: Label | null = null;

  for (const line of lines) {
    const t = line.text;
    if (/^(PROVINSI|KABUPATEN|KOTA|KAB\.)\b/i.test(t.trim())) { current = null; continue; }
    const m = matchLabel(line.words, t);
    if (m) {
      current = m.label;
      if (SKIP.has(m.label)) continue;
      const v = valueOf(line, m.n);
      if (!v.text) continue;
      const lh = line.bbox.y1 - line.bbox.y0;
      switch (m.label) {
        case 'nik': {
          const digits = ocrDigits(v.text);
          out.nik = { ...ext(digits, v.words, digits.length === 16 ? 0 : 30), review: true };
          break;
        }
        case 'nama': out.nama = ext(v.text.replace(/[^\p{L}\s'.\-]/gu, '').trim(), v.words); break;
        case 'ttl': {
          const d = parseDate(v.text);
          const comma = v.text.lastIndexOf(',');
          const dm = v.text.match(/\d{1,2}\s*[-/.]\s*\d{1,2}\s*[-/.]\s*\d{4}/);
          const place = comma > 0 ? v.text.slice(0, comma) : dm ? v.text.slice(0, dm.index) : v.text;
          const placeWords = v.words.filter((w) => !/\d/.test(w.text));
          const dateWords = v.words.filter((w) => /\d/.test(w.text));
          if (place.trim()) out.tempat = ext(place.replace(/[^\p{L}\s'.\-]/gu, '').trim(), placeWords);
          if (d) out.tanggal = ext(d, dateWords);
          break;
        }
        case 'wn': {
          const s = letters(v.text).toUpperCase();
          const wn = levenshtein(s.slice(0, 3), 'WNI') <= 1 ? 'WNI' : levenshtein(s.slice(0, 3), 'WNA') <= 1 ? 'WNA' : null;
          if (wn) out.kewarganegaraan = ext(wn, v.words);
          break;
        }
        case 'alamat': case 'rtrw': case 'keldesa': case 'kecamatan': {
          const ws = filt(v.words, lh);
          raw[m.label] = { text: joinWords(ws), words: ws };
          break;
        }
      }
      continue;
    }
    // Baris lanjutan alamat (alamat panjang terpotong ke baris berikutnya).
    if (current === 'alamat' && raw.alamat && !/\d{3}\s*\/\s*\d{3}/.test(t)) {
      const ws = filt(line.words, line.bbox.y1 - line.bbox.y0);
      if (ws.length) raw.alamat = { text: `${raw.alamat.text} ${joinWords(ws)}`, words: [...raw.alamat.words, ...ws] };
    }
  }

  // NIK tanpa label terbaca: cari deretan 16 digit di baris mana pun.
  if (!out.nik || out.nik.value.length !== 16) {
    for (const l of lines) for (const w of l.words) {
      if (w.text.replace(/[^0-9A-Za-z]/g, '').length < 14) continue;
      const dg = ocrDigits(w.text);
      if (dg.length === 16) { out.nik = { ...ext(dg, [w], 15), review: true }; break; }
    }
  }

  const parts: AlamatParts = {};
  if (raw.alamat?.text) parts.alamat = raw.alamat;
  const rr = raw.rtrw ? parseRtRw(raw.rtrw.text) : null;
  if (rr && raw.rtrw) parts.rtrw = { rt: rr[0], rw: rr[1], words: raw.rtrw.words };
  if (raw.keldesa?.text) parts.keldesa = raw.keldesa;
  if (raw.kecamatan?.text) parts.kecamatan = raw.kecamatan;
  const alamat = alamatFromParts(parts);
  if (alamat) out.alamat = alamat;
  return { data: out, parts, layout };
}

export const parseKtp = (lines: OcrLine[], pageWidth?: number): KtpData => parseKtpDetailed(lines, pageWidth).data;
