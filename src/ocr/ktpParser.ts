import { parseDate, type YMD } from '../biodata/dates';
import { ocrDigits } from '../biodata/fields';
import { levenshtein, squash, titleCase } from '../biodata/text';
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

type Label = 'nik' | 'nama' | 'ttl' | 'alamat' | 'rtrw' | 'keldesa' | 'kecamatan' | 'wn' | 'skip';
const LABELS: [Label, string][] = [
  ['nik', 'nik'], ['nama', 'nama'], ['ttl', 'tempattgllahir'], ['ttl', 'tempattanggallahir'],
  ['alamat', 'alamat'], ['rtrw', 'rtrw'], ['keldesa', 'keldesa'], ['keldesa', 'kelurahandesa'], ['kecamatan', 'kecamatan'],
  ['wn', 'kewarganegaraan'],
  // dilewati (tidak diekstrak sama sekali)
  ['skip', 'jeniskelamin'], ['skip', 'goldarah'], ['skip', 'agama'], ['skip', 'statusperkawinan'], ['skip', 'pekerjaan'], ['skip', 'berlakuhingga'],
];

const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

/** Mencocokkan awal baris dengan label (toleran salah baca). Mengembalikan label dan jumlah kata label. */
function matchLabel(words: OcrWord[], text: string): { label: Label; n: number } | null {
  const colon = text.search(/[:;]/);
  const tries: { s: string; n: number }[] = [];
  if (colon > 0) {
    const head = text.slice(0, colon);
    tries.push({ s: letters(head), n: head.trim().split(/\s+/).length });
  }
  for (let n = 1; n <= Math.min(3, words.length); n++) tries.push({ s: letters(words.slice(0, n).map((w) => w.text).join('')), n });
  let best: { label: Label; n: number; d: number } | null = null;
  for (const t of tries) {
    if (t.s.length < 3) continue;
    for (const [label, key] of LABELS) {
      const d = levenshtein(t.s, key);
      const tol = key.length <= 4 ? (t.s.length === key.length ? 1 : 0) : Math.max(1, Math.floor(key.length * 0.25));
      if (d <= tol && (!best || d < best.d)) best = { label, n: t.n, d };
    }
  }
  return best ? { label: best.label, n: best.n } : null;
}

const avg = (ws: OcrWord[]) => (ws.length ? ws.reduce((a, w) => a + w.conf, 0) / ws.length : 0);
const cleanVal = (s: string) => squash(s.replace(/^[\s:;.,\-–]+/, ''));

interface Val { text: string; words: OcrWord[] }

function valueOf(line: OcrLine, n: number): Val {
  // Kata setelah label; buang token titik dua tersendiri.
  let ws = line.words.slice(n);
  while (ws.length && /^[:;.\-–]+$/.test(ws[0].text)) ws = ws.slice(1);
  const text = cleanVal(ws.map((w) => w.text).join(' '));
  return { text, words: ws };
}

const ext = <T>(value: T, ws: OcrWord[], penalty = 0): Extracted<T> =>
  ({ value, conf: Math.max(0, avg(ws) - penalty), bbox: unionBox(ws.map((w) => w.bbox)) });

/** "DI YOGYAKARTA" → "DI Yogyakarta", "DKI JAKARTA" → "DKI Jakarta", "JL." → "Jl." */
const placeCase = (s: string) => titleCase(s).replace(/\bDi Yogyakarta\b/, 'DI Yogyakarta').replace(/\bDki\b/, 'DKI').replace(/\bRt\b/g, 'RT').replace(/\bRw\b/g, 'RW');

export function parseKtp(lines: OcrLine[]): KtpData {
  const out: KtpData = {};
  let provinsi: Val | null = null, kabkota: Val | null = null;
  const parts: Partial<Record<'alamat' | 'rtrw' | 'keldesa' | 'kecamatan', Val>> = {};
  let current: Label | null = null;

  for (const line of lines) {
    const t = line.text;
    const up = t.toUpperCase();
    if (!provinsi && /^PROVINSI\b/.test(up)) { provinsi = { text: cleanVal(t.replace(/^\S+/, '')), words: line.words.slice(1) }; current = null; continue; }
    if (!kabkota && /^(KABUPATEN|KOTA|KAB\.)\b/.test(up)) { kabkota = { text: cleanVal(t), words: line.words }; current = null; continue; }
    const m = matchLabel(line.words, t);
    if (m) {
      current = m.label;
      if (m.label === 'skip') continue;
      const v = valueOf(line, m.n);
      if (!v.text) continue;
      switch (m.label) {
        case 'nik': {
          const digits = ocrDigits(v.text);
          out.nik = ext(digits, v.words, digits.length === 16 ? 0 : 30);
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
        default: parts[m.label] = v;
      }
      continue;
    }
    // Baris lanjutan alamat (alamat panjang terpotong ke baris berikutnya).
    if (current === 'alamat' && parts.alamat && !/\d{3}\s*\/\s*\d{3}/.test(t)) {
      parts.alamat = { text: `${parts.alamat.text} ${cleanVal(t)}`, words: [...parts.alamat.words, ...line.words] };
    }
  }

  // NIK tanpa label terbaca: cari deretan 16 digit di baris mana pun.
  if (!out.nik || out.nik.value.length !== 16) {
    for (const l of lines) for (const w of l.words) {
      if (w.text.replace(/[^0-9A-Za-z]/g, '').length < 14) continue;
      const dg = ocrDigits(w.text);
      if (dg.length === 16) { out.nik = ext(dg, [w], 15); break; }
    }
  }

  if (parts.alamat) {
    const rt = parts.rtrw?.text.match(/(\d{1,3})\s*\/\s*(\d{1,3})/);
    const seg = [
      placeCase(parts.alamat.text),
      rt ? `RT ${rt[1].padStart(3, '0')}/RW ${rt[2].padStart(3, '0')}` : '',
      parts.keldesa ? placeCase(parts.keldesa.text) : '',
      parts.kecamatan ? placeCase(parts.kecamatan.text) : '',
      kabkota ? placeCase(kabkota.text).replace(/^Kab\.?\s/i, 'Kabupaten ') : '',
      provinsi ? placeCase(provinsi.text) : '',
    ].filter(Boolean);
    const ws = [parts.alamat, parts.rtrw, parts.keldesa, parts.kecamatan].flatMap((v) => v?.words ?? []);
    out.alamat = ext(seg.join(', '), ws);
  }
  return out;
}
