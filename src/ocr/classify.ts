import { item, type CheckItem } from '../core/result';
import { rules } from '../rules';
import type { OcrPage } from './types';

type Kind = 'ijazah' | 'ktp' | 'skl';
const C = rules.classify;

/** Teks untuk pencocokan kata kunci: huruf besar, angka yang mirip huruf disamakan. */
export const keyText = (p: Pick<OcrPage, 'lines'>) =>
  p.lines.map((l) => l.text).join('\n').toUpperCase().replace(/0/g, 'O').replace(/1/g, 'I').replace(/5/g, 'S');

/** Klasifikasi jenis dokumen dari OCR halaman pertama. Hanya peringatan (Perhatikan). */
export function classify(kind: Kind, page: Pick<OcrPage, 'lines'>): CheckItem[] {
  const t = keyText(page);
  const R = C[kind];
  const out: CheckItem[] = [];
  const re = (s: string) => new RegExp(s);
  if (t.replace(/\s/g, '').length < 20) {
    return [item('jenis', 'cek', 'Isi dokumen belum bisa dibaca alat', 'Tulisan terlalu sedikit atau buram untuk dikenali.')];
  }
  // `kecuali`: peringatan dilewati jika pola ini juga terbaca (misalnya ijazah yang jelas menyebut SARJANA).
  for (const w of R.warn) if (re(w.pola).test(t) && !('kecuali' in w && w.kecuali && re(w.kecuali).test(t))) out.push(item('jenis', 'perhatikan', w.judul, w.pesan, `Pastikan yang diunggah adalah ${rules.documents.items[kind].label}.`));
  if (kind === 'ijazah') {
    const I = C.ijazah;
    if (re(I.foreign).test(t) && !re(I.local).test(t) && !re(I.equivalence).test(t)) {
      out.push(item('jenis', 'perhatikan', 'Tampak ijazah luar negeri tanpa keterangan penyetaraan',
        'Ijazah S1 luar negeri harus disetarakan.', 'Gabungkan surat penyetaraan dalam berkas ijazah (tambahkan sebagai halaman).'));
    }
  }
  if (kind === 'skl' && re(C.skl.sarjanaTanpaProfesi).test(t) && !re(C.skl.expect).test(t)) {
    out.push(item('jenis', 'perhatikan', 'Tampak SKL/BA yudisium S1, bukan Profesi Insinyur',
      'Ditemukan kata SARJANA tanpa kata PROFESI INSINYUR.', 'Unggah SKL Program Profesi Insinyur yang dikirim admin lewat email.'));
  }
  if (!out.length) {
    if (re(R.expect).test(t)) out.push(item('jenis', 'lolos', `Tampak seperti ${rules.documents.items[kind].label}`, 'Berdasarkan kata kunci yang terbaca.'));
    else out.push(item('jenis', 'perhatikan', 'Jenis dokumen belum dikenali', R.expectMsg, `Pastikan yang diunggah adalah ${rules.documents.items[kind].label} dan tulisannya terbaca.`));
  }
  return out;
}
