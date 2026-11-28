import { parseDate, type YMD } from '../biodata/dates';
import { squash } from '../biodata/text';
import { unionBox, type Extracted, type OcrLine } from './types';

/** Kandidat isian dari ijazah; tata letak antarkampus beragam, jadi bisa lebih dari satu. */
export interface IjazahData {
  nama: Extracted[];
  tempat: Extracted[];
  tanggal: Extracted<YMD>[];
}

const STOP = /\b(UNIVERSITAS|UNIVERSITY|INSTITUT|INSTITUTE|SEKOLAH|POLITEKNIK|FAKULTAS|FACULTY|IJAZAH|REPUBLIK|INDONESIA|SARJANA|BACHELOR|REKTOR|RECTOR|DEKAN|DEAN|NOMOR|NO\.|NIM|PROGRAM|STUDI|GELAR|DEGREE|TEKNIK|ENGINEERING|DIBERIKAN|KEPADA|MENYATAKAN|BAHWA|LAHIR|TANGGAL|TEMPAT|YOGYAKARTA|NIP|NIRM|AKREDITASI|KEMENTERIAN|MINISTRY)\b/i;

const avgConf = (ls: OcrLine[]) => (ls.length ? ls.reduce((a, l) => a + l.conf, 0) / ls.length : 0);
const box = (ls: OcrLine[]) => unionBox(ls.map((l) => l.bbox));
const looksLikeName = (s: string) => {
  const w = s.trim().split(/\s+/);
  return w.length >= 1 && w.length <= 7 && /^[\p{L}\s'.,\-]+$/u.test(s) && s.replace(/[^\p{L}]/gu, '').length >= 3 && !STOP.test(s);
};
const cleanName = (s: string) => squash(s.replace(/^[\s:;.\-–]+/, '').replace(/[^\p{L}\s'.,\-]/gu, ''));

export function parseIjazah(lines: OcrLine[]): IjazahData {
  const nama: (Extracted & { score: number })[] = [];
  const tempat: Extracted[] = [];
  const tanggal: Extracted<YMD>[] = [];

  // Gabungkan semua baris supaya pola yang terpotong antarbaris tetap terbaca; simpan offset per baris.
  const starts: number[] = [];
  let joined = '';
  lines.forEach((l) => { starts.push(joined.length); joined += l.text + ' '; });
  const linesIn = (a: number, b: number) => lines.filter((_, i) => starts[i] < b && starts[i] + lines[i].text.length >= a);

  const placePatterns = [
    /lahir\s+di\s+([\p{L}\s.'\-]+?)\s*(?:,|pada\s+tanggal|tanggal|tgl\.?)\s*((?:\d{1,2}\s+[A-Za-z]+\.?\s+\d{4})|(?:\d{1,2}\s*[-/.]\s*\d{1,2}\s*[-/.]\s*\d{4}))/giu,
    /tempat\s*(?:,|dan|&)?\s*(?:tanggal|tgl\.?)\s*lahir\s*[:;]?\s*([\p{L}\s.'\-]+?)\s*,\s*((?:\d{1,2}\s+[A-Za-z]+\.?\s+\d{4})|(?:\d{1,2}\s*[-/.]\s*\d{1,2}\s*[-/.]\s*\d{4}))/giu,
    /born\s+in\s+([\p{L}\s.'\-]+?)\s*,?\s*on\s+((?:[A-Za-z]+\s+\d{1,2},?\s+\d{4})|(?:\d{1,2}\s+[A-Za-z]+\s+\d{4}))/giu,
  ];
  let lahirIdx = -1;
  placePatterns.forEach((re, pi) => {
    for (let m = re.exec(joined); m; m = re.exec(joined)) {
      const ls = linesIn(m.index, m.index + m[0].length);
      const d = parseDate(m[2]);
      const penalty = pi === 2 ? 10 : 0; // pola bahasa Inggris: cadangan
      const pl = squash(m[1]);
      if (pl && pl.length <= 40) tempat.push({ value: pl, conf: avgConf(ls) - penalty, bbox: box(ls) });
      if (d) tanggal.push({ value: d, conf: avgConf(ls) - penalty, bbox: box(ls) });
      if (lahirIdx < 0 && ls.length) lahirIdx = lines.indexOf(ls[0]);
    }
  });

  const addName = (s: string, ls: OcrLine[], score: number) => {
    const v = cleanName(s);
    if (looksLikeName(v)) nama.push({ value: v, conf: avgConf(ls) - (100 - score) * 0.3, bbox: box(ls), score });
  };

  lines.forEach((l, i) => {
    // a. label "Nama :"
    const lab = l.text.match(/^\s*nama\s*(?:lengkap)?\s*[:;]\s*(.+)$/i);
    if (lab) addName(lab[1], [l], 100);
    // b. setelah "diberikan kepada" / "menyatakan bahwa" / "kepada"
    const k = l.text.match(/(?:diberikan\s+kepada|menyatakan\s+bahwa|kepada|is\s+hereby\s+awarded\s+to|awarded\s+to|certifies\s+that)\s*[:;]?\s*(.*)$/i);
    if (k) {
      if (k[1] && looksLikeName(cleanName(k[1]))) addName(k[1], [l], 90);
      else if (lines[i + 1]) addName(lines[i + 1].text, [lines[i + 1]], 85);
    }
  });
  // c. baris tepat sebelum pola "lahir"
  if (lahirIdx > 0) addName(lines[lahirIdx - 1].text, [lines[lahirIdx - 1]], 75);
  // d. baris yang paling menonjol (huruf paling tinggi) dan tampak seperti nama
  const prominent = lines.filter((l) => looksLikeName(cleanName(l.text)))
    .sort((a, b) => (b.bbox.y1 - b.bbox.y0) - (a.bbox.y1 - a.bbox.y0))[0];
  if (prominent) addName(prominent.text, [prominent], 60);

  // Gabungkan kandidat yang sama (tanpa membedakan huruf besar/kecil), ambil skor tertinggi.
  const byKey = new Map<string, Extracted & { score: number }>();
  for (const c of nama) {
    const key = c.value.toLowerCase();
    const prev = byKey.get(key);
    if (!prev || c.score > prev.score) byKey.set(key, prev ? { ...c, score: Math.max(c.score, prev.score) + 5 } : c);
  }
  const ranked = [...byKey.values()].sort((a, b) => b.score - a.score || b.conf - a.conf).map(({ score: _s, ...e }) => e);

  const uniq = <T>(xs: Extracted<T>[], key: (v: T) => string) => {
    const seen = new Set<string>();
    return xs.sort((a, b) => b.conf - a.conf).filter((x) => { const k = key(x.value); if (seen.has(k)) return false; seen.add(k); return true; });
  };
  return {
    nama: ranked,
    tempat: uniq(tempat, (v) => v.toLowerCase()),
    tanggal: uniq(tanggal, (v) => `${v.y}-${v.m}-${v.d}`),
  };
}
