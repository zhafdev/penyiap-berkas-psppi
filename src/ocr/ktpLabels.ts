import { levenshtein } from '../biodata/text';
import type { OcrWord } from './types';

/**
 * Label baris e-KTP. Label yang isinya tidak diambil (agama, status, pekerjaan, dan seterusnya)
 * tetap dikenali supaya posisinya bisa dipakai untuk geometri kartu, tetapi nilainya tidak dibaca.
 */
export type Label = 'nik' | 'nama' | 'ttl' | 'jk' | 'alamat' | 'rtrw' | 'keldesa' | 'kecamatan'
  | 'agama' | 'status' | 'pekerjaan' | 'wn' | 'berlaku' | 'goldarah';

export const LABELS: [Label, string][] = [
  ['nik', 'nik'], ['nama', 'nama'], ['ttl', 'tempattgllahir'], ['ttl', 'tempattanggallahir'],
  ['alamat', 'alamat'], ['rtrw', 'rtrw'], ['keldesa', 'keldesa'], ['keldesa', 'kelurahandesa'], ['kecamatan', 'kecamatan'],
  ['wn', 'kewarganegaraan'],
  ['jk', 'jeniskelamin'], ['goldarah', 'goldarah'], ['agama', 'agama'], ['status', 'statusperkawinan'], ['pekerjaan', 'pekerjaan'], ['berlaku', 'berlakuhingga'],
];

/** Label yang nilainya dilewati tanpa disimpan (minimisasi data). */
export const SKIP = new Set<Label>(['jk', 'goldarah', 'agama', 'status', 'pekerjaan', 'berlaku']);

/** Urutan baris di bawah NIK pada e-KTP; jaraknya antarbaris sama. */
export const ROW_ORDER: Label[] = ['nama', 'ttl', 'jk', 'alamat', 'rtrw', 'keldesa', 'kecamatan', 'agama', 'status', 'pekerjaan', 'wn', 'berlaku'];

/** Label yang menjorok ke kanan (sub-baris alamat). */
export const INDENTED = new Set<Label>(['rtrw', 'keldesa', 'kecamatan']);

export const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

/**
 * Token satu karakter yang kemungkinan titik dua salah baca ("7", "1", "i", "|", ":").
 * Huruf kapital tunggal tidak termasuk, karena isi KTP kapital dan bisa berupa inisial ("M. FAJAR").
 */
export const colonLike = (t: string) => {
  const core = t.replace(/[^\p{L}\p{N}]/gu, '');
  return core.length === 0 || (core.length === 1 && !/^\p{Lu}$/u.test(core));
};

/** Mencocokkan awal baris dengan label (toleran salah baca). Mengembalikan label dan jumlah kata label. */
export function matchLabel(words: OcrWord[], text: string): { label: Label; n: number } | null {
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
