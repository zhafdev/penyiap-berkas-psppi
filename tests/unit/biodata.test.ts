import { describe, expect, it } from 'vitest';
import { crossCheck } from '../../src/biodata/crossCheck';
import { fmtLong, fmtShort, parseDate } from '../../src/biodata/dates';
import { charDiff, describeDiff } from '../../src/biodata/diff';
import { checkAddress, checkNik, cleanLinkedIn, cleanName, cleanPlace, JUDUL_TA, nikDate, ocrDigits, passportFields } from '../../src/biodata/fields';
import { titleCase } from '../../src/biodata/text';

// Semua nama dan nomor di sini fiktif.
const st = (items: { id: string; status: string }[], id: string) => items.find((i) => i.id === id)?.status;

describe('nama (DR-03)', () => {
  it('kapital semua dan gelar belakang setelah koma', () => {
    const r = cleanName('JONI ISKANDAR, S.T., M.T.');
    expect(r.value).toBe('Joni Iskandar');
    expect(st(r.items, 'nama-gelar')).toBe('perbaiki');
    expect(st(r.items, 'nama-kapital')).toBe('perhatikan');
  });
  it('gelar depan dan belakang tanpa koma', () => {
    expect(cleanName('Ir. Dr. Budi Santoso ST').value).toBe('Budi Santoso');
    expect(cleanName('budi santoso S.T').value).toBe('Budi Santoso');
  });
  it('H./Hj. hanya diperingatkan, tidak dihapus', () => {
    const r = cleanName('Hj. Siti Aminah');
    expect(r.value).toBe('Hj. Siti Aminah');
    expect(st(r.items, 'nama-haji')).toBe('perhatikan');
  });
  it("apostrof dipertahankan (Adiba')", () => {
    expect(cleanName("ADIBA' NUR HASANAH").value).toBe("Adiba' Nur Hasanah");
  });
  it('spasi dipertahankan apa adanya (Abdur Rahman tidak digabung)', () => {
    expect(cleanName('ABDUR RAHMAN').value).toBe('Abdur Rahman');
  });
  it('title case dengan tanda hubung', () => {
    expect(titleCase('SITI NUR-HALIZA')).toBe('Siti Nur-Haliza');
  });
});

describe('diff per karakter', () => {
  it('Ardiansyah → Ardiasyah: huruf hilang', () => {
    expect(describeDiff('Ardiansyah', 'Ardiasyah')).toEqual(['huruf "n" hilang']);
  });
  it("Adiba' → Adiba: apostrof hilang", () => {
    expect(describeDiff("Adiba' Nur", 'Adiba Nur')).toEqual(['apostrof hilang']);
  });
  it('Abdurrahman vs Abdur Rahman: spasi', () => {
    expect(describeDiff('Abdurrahman', 'Abdur Rahman')).toEqual(['ada spasi tambahan']);
    expect(describeDiff('Abdur Rahman', 'Abdurrahman')).toEqual(['spasi hilang']);
  });
  it('Mekkah vs Makkah: huruf tertukar', () => {
    expect(describeDiff('Makkah', 'Mekkah')).toEqual(['"a" tertulis "e"']);
  });
  it('rekonstruksi diff utuh', () => {
    const ops = charDiff('Ardiansyah', 'Ardiasyah');
    expect(ops.filter((o) => o.op !== 'ins').map((o) => o.text).join('')).toBe('Ardiansyah');
    expect(ops.filter((o) => o.op !== 'del').map((o) => o.text).join('')).toBe('Ardiasyah');
  });
});

describe('tempat lahir (DR-03)', () => {
  it('nama provinsi ditolak (Lampung)', () => {
    const r = cleanPlace('LAMPUNG');
    expect(r.value).toBe('Lampung');
    expect(st(r.items, 'tempat-provinsi')).toBe('perbaiki');
    expect(r.items.find((i) => i.id === 'tempat-provinsi')!.fix).toContain('Bandar Lampung');
  });
  it('Bandar Lampung diterima', () => {
    expect(cleanPlace('bandar lampung')).toMatchObject({ value: 'Bandar Lampung' });
    expect(cleanPlace('bandar lampung').items.some((i) => i.status === 'perbaiki')).toBe(false);
  });
  it('Mekkah/Makkah diperingatkan', () => {
    expect(st(cleanPlace('Mekkah').items, 'tempat-ejaan')).toBe('perhatikan');
    expect(st(cleanPlace('Mekah').items, 'tempat-ejaan')).toBe('perhatikan');
  });
  it('nama yang bisa kota atau provinsi hanya diperingatkan', () => {
    expect(st(cleanPlace('Bengkulu').items, 'tempat-provinsi')).toBe('perhatikan');
    expect(cleanPlace('Yogyakarta').items.length).toBe(0);
  });
});

describe('tanggal', () => {
  it('format Indonesia, angka, singkatan, Inggris, dan salah baca OCR', () => {
    expect(parseDate('lahir pada tanggal 1 Maret 1985')).toEqual({ y: 1985, m: 3, d: 1 });
    expect(parseDate('01-03-1985')).toEqual({ y: 1985, m: 3, d: 1 });
    expect(parseDate('1 Mrt 1985')).toEqual({ y: 1985, m: 3, d: 1 });
    expect(parseDate('1 Marct 1985')).toEqual({ y: 1985, m: 3, d: 1 });
    expect(parseDate('March 1, 1985')).toEqual({ y: 1985, m: 3, d: 1 });
    expect(parseDate('31 Februari 1985')).toBeNull();
  });
  it('dua format siap salin', () => {
    expect(fmtShort({ y: 1985, m: 3, d: 1 })).toBe('01-03-1985');
    expect(fmtLong({ y: 1985, m: 3, d: 1 })).toBe('1 Maret 1985');
  });
});

describe('NIK (DR-03)', () => {
  const NIK = '3471014103850001'; // fiktif: perempuan (41 = 1+40), 01-03-1985
  it('15 dan 17 digit ditolak', () => {
    expect(st(checkNik(NIK.slice(0, 15), null).items, 'nik-format')).toBe('perbaiki');
    expect(st(checkNik(NIK + '1', null).items, 'nik-format')).toBe('perbaiki');
    expect(checkNik(NIK.slice(0, 15), null).items[0].title).toContain('15 digit');
  });
  it('tanggal +40 untuk perempuan', () => {
    expect(nikDate(NIK)).toEqual({ d: 1, m: 3, yy: 85, female: true });
    expect(st(checkNik(NIK, { y: 1985, m: 3, d: 1 }).items, 'nik-tanggal')).toBe('lolos');
  });
  it('bulan tertukar (1 Mei vs 1 Maret) terdeteksi lewat NIK', () => {
    const r = checkNik(NIK, { y: 1985, m: 5, d: 1 });
    expect(st(r.items, 'nik-tanggal')).toBe('perhatikan');
    expect(r.items.find((i) => i.id === 'nik-tanggal')!.detail).toContain('tertukar');
  });
  it('salah baca OCR pada NIK diperbaiki', () => {
    expect(ocrDigits('347IO14IO385OOOl')).toBe('3471014103850001');
  });
});

describe('LinkedIn (DR-03)', () => {
  it('http://www.linkedin.com tanpa profil ditolak', () => {
    const r = cleanLinkedIn('http://www.linkedin.com');
    expect(st(r.items, 'linkedin')).toBe('perbaiki');
    expect(r.items[0].title).toBe('Tautan LinkedIn bermasalah');
  });
  it('dinormalisasi ke https://www.linkedin.com/in/<slug>/', () => {
    expect(cleanLinkedIn('linkedin.com/in/joni-iskandar').value).toBe('https://www.linkedin.com/in/joni-iskandar/');
    expect(cleanLinkedIn('http://id.linkedin.com/in/joni-iskandar?trk=abc').value).toBe('https://www.linkedin.com/in/joni-iskandar/');
    expect(cleanLinkedIn('https://www.linkedin.com/in/joni-iskandar/').items.some((i) => i.status === 'perbaiki')).toBe(false);
  });
  it('halaman feed bukan profil', () => {
    expect(st(cleanLinkedIn('https://www.linkedin.com/feed/').items, 'linkedin')).toBe('perbaiki');
  });
});

describe('alamat, paspor, judul TA (DR-03)', () => {
  it('alamat tanpa kode pos ditolak', () => {
    expect(st(checkAddress('Jl. Mawar No. 1, Sleman', '').items, 'kodepos')).toBe('perbaiki');
  });
  it('kode pos ditambahkan ke alamat', () => {
    const r = checkAddress('Jl. Mawar No. 1, Sleman', '55281');
    expect(r.value).toBe('Jl. Mawar No. 1, Sleman, 55281');
    expect(r.items).toEqual([]);
  });
  it('kode pos 4 digit ditolak', () => {
    expect(st(checkAddress('Jl. Mawar', '5528').items, 'kodepos')).toBe('perbaiki');
  });
  it('WNI: paspor dan tanggal berlaku "-"', () => {
    const p = passportFields('WNI', 'A123', '2030-01-01');
    expect(p.paspor.value).toBe('-');
    expect(p.berlaku.value).toBe('-');
  });
  it('WNA wajib paspor; tanggal berlaku boleh "-"', () => {
    expect(passportFields('WNA', '', '').paspor.items[0].status).toBe('perbaiki');
    expect(passportFields('WNA', 'X1234567', '').berlaku.value).toBe('-');
  });
  it('judul TA selalu "-"', () => {
    expect(JUDUL_TA).toBe('-');
  });
});

describe('cek silang ijazah vs KTP vs isian', () => {
  const ij = { nama: 'ARDIANSYAH PUTRA', tempat: 'BANDAR LAMPUNG', tanggal: { y: 1985, m: 3, d: 1 } };
  it('nama di isian kehilangan huruf (Ardiasyah)', () => {
    const items = crossCheck({ ijazah: ij, ktp: {} }, { nama: 'Ardiasyah Putra', tempat: 'Bandar Lampung', tanggal: ij.tanggal }, false);
    const n = items.find((i) => i.id === 'silang-nama')!;
    expect(n.status).toBe('perbaiki');
    expect(n.title).toBe('Konfirmasi penulisan nama');
    expect(n.detail).toContain('huruf "n" hilang');
  });
  it('tempat "Lampung" vs ijazah "Bandar Lampung"', () => {
    const items = crossCheck({ ijazah: ij, ktp: {} }, { nama: 'Ardiansyah Putra', tempat: 'Lampung', tanggal: ij.tanggal }, false);
    expect(st(items, 'silang-tempat')).toBe('perbaiki');
  });
  it('bulan tertukar: 1 Mei diisi padahal ijazah 1 Maret', () => {
    const items = crossCheck({ ijazah: ij, ktp: {} }, { nama: 'Ardiansyah Putra', tempat: 'Bandar Lampung', tanggal: { y: 1985, m: 5, d: 1 } }, false);
    const t = items.find((i) => i.id === 'silang-tanggal')!;
    expect(t.status).toBe('perbaiki');
    expect(t.detail).toContain('tertukar');
  });
  it('ijazah dan KTP berbeda tanpa dokumen perubahan nama → Perbaiki', () => {
    const items = crossCheck({ ijazah: ij, ktp: { nama: 'ARDIANSYAH PUTRA', tempat: 'LAMPUNG SELATAN' } },
      { nama: 'Ardiansyah Putra', tempat: 'Bandar Lampung', tanggal: ij.tanggal }, false);
    const b = items.find((i) => i.id === 'beda-tempat')!;
    expect(b.status).toBe('perbaiki');
    expect(b.fix).toContain('dokumen perubahan nama');
  });
  it('dengan dokumen perubahan nama → Perhatikan', () => {
    const items = crossCheck({ ijazah: ij, ktp: { tempat: 'LAMPUNG SELATAN' } },
      { nama: 'Ardiansyah Putra', tempat: 'Bandar Lampung', tanggal: ij.tanggal }, true);
    expect(st(items, 'beda-tempat')).toBe('perhatikan');
  });
  it('semua sama → tidak ada butir', () => {
    const items = crossCheck({ ijazah: ij, ktp: { nama: 'Ardiansyah Putra', tempat: 'Bandar Lampung', tanggal: ij.tanggal, nik: '1871010103850001' } },
      { nama: 'Ardiansyah Putra', tempat: 'Bandar Lampung', tanggal: ij.tanggal }, false);
    expect(items).toEqual([]);
  });
  it('setiap Perbaiki punya langkah perbaikan (DR-07)', () => {
    const items = crossCheck({ ijazah: ij, ktp: { nama: 'ARDIASYAH', tempat: 'LAMPUNG', tanggal: { y: 1985, m: 5, d: 1 }, nik: '1871010105850001' } },
      { nama: 'Ardiasyah', tempat: 'Lampung', tanggal: { y: 1985, m: 5, d: 1 } }, false);
    expect(items.length).toBeGreaterThan(3);
    for (const i of items.filter((x) => x.status !== 'lolos')) expect(i.fix, i.id).toBeTruthy();
  });
});
