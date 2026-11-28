import { item, type CheckItem } from '../core/result';
import { fmtLong, sameDate, type YMD } from './dates';
import { describeDiff } from './diff';
import { cleanName, cleanPlace, nikDate } from './fields';
import { normQuotes } from './text';

export interface Sources {
  ijazah: { nama?: string; tempat?: string; tanggal?: YMD | null };
  ktp: { nama?: string; tempat?: string; tanggal?: YMD | null; nik?: string };
}
export interface Final { nama: string; tempat: string; tanggal: YMD | null }

const norm = (s: string) => normQuotes(s).toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Cek silang isian akhir terhadap ijazah S1 (acuan) dan KTP.
 * SIMASTER harus mengikuti ijazah S1; perbedaan ijazah–KTP butuh dokumen perubahan nama jika mengacu ke akta.
 */
export function crossCheck(src: Sources, fin: Final, hasNameChangeDoc: boolean): CheckItem[] {
  const out: CheckItem[] = [];
  const docFix = hasNameChangeDoc
    ? undefined
    : 'Isian SIMASTER tetap mengikuti ijazah S1. Jika datamu mengacu ke akta/putusan pengadilan, unggah dokumen perubahan nama di Langkah 1. Jika perbedaan ini karena alat salah baca, tekan "Abaikan" pada sumbernya.';

  const textField = (key: 'nama' | 'tempat', label: string, clean: (s: string) => string) => {
    const ij = src.ijazah[key] ? clean(src.ijazah[key]!) : '';
    const kt = src.ktp[key] ? clean(src.ktp[key]!) : '';
    if (ij && fin[key] && norm(fin[key]) !== norm(ij)) {
      out.push(item(`silang-${key}`, 'perbaiki', key === 'nama' ? 'Konfirmasi penulisan nama' : `Konfirmasi penulisan ${label}`,
        `Isian berbeda dengan ijazah S1 ("${ij}"): ${describeDiff(ij, fin[key]).join('; ')}.`,
        `Samakan huruf demi huruf dengan ijazah S1, termasuk spasi dan apostrof.`));
    }
    if (ij && kt && norm(ij) !== norm(kt)) {
      out.push(item(`beda-${key}`, hasNameChangeDoc ? 'perhatikan' : 'perbaiki', `${label[0].toUpperCase() + label.slice(1)} di ijazah dan KTP berbeda`,
        `Ijazah "${ij}", KTP "${kt}": ${describeDiff(ij, kt).join('; ')}.${hasNameChangeDoc ? ' Dokumen perubahan nama sudah diunggah.' : ''}`,
        docFix ?? 'Pastikan dokumen perubahan nama memuat surat pernyataan bermeterai dan akta.'));
    }
  };
  textField('nama', 'nama', (s) => cleanName(s).value);
  textField('tempat', 'tempat lahir', (s) => cleanPlace(s).value);

  // Tanggal lahir: ijazah (acuan), KTP, dan NIK.
  const ij = src.ijazah.tanggal ?? null, kt = src.ktp.tanggal ?? null;
  if (ij && fin.tanggal && !sameDate(ij, fin.tanggal)) {
    out.push(item('silang-tanggal', 'perbaiki', 'Tanggal lahir berbeda dengan ijazah S1',
      `Ijazah ${fmtLong(ij)}, isian ${fmtLong(fin.tanggal)}.${ij.d === fin.tanggal.d && ij.y === fin.tanggal.y ? ' Bulannya tertukar.' : ''}`,
      'Samakan tanggal lahir dengan ijazah S1.'));
  }
  if (ij && kt && !sameDate(ij, kt)) {
    out.push(item('beda-tanggal', hasNameChangeDoc ? 'perhatikan' : 'perbaiki', 'Tanggal lahir di ijazah dan KTP berbeda',
      `Ijazah ${fmtLong(ij)}, KTP ${fmtLong(kt)}.`, docFix ?? 'Pastikan dokumen perubahan nama memuat akta yang sesuai.'));
  }
  const nd = src.ktp.nik ? nikDate(src.ktp.nik) : null;
  const ref = ij ?? fin.tanggal;
  if (nd && ref && !(nd.d === ref.d && nd.m === ref.m && nd.yy === ref.y % 100)) {
    out.push(item('nik-vs-lahir', 'perhatikan', 'Tanggal di NIK berbeda dengan tanggal lahir acuan',
      `NIK menunjukkan ${String(nd.d).padStart(2, '0')}-${String(nd.m).padStart(2, '0')}-${String(nd.yy).padStart(2, '0')}.`,
      'Cek ulang NIK dan tanggal lahir. Tanggal lahir di SIMASTER mengikuti ijazah S1.'));
  }
  return out;
}
