import { describe, expect, it } from 'vitest';
import { findNameInIjazah } from '../../src/ocr/nameMatch';
import type { OcrLine } from '../../src/ocr/types';

/** Teks menjadi baris OCR tiruan. Semua nama di sini fiktif. */
function lines(text: string, conf = 90): OcrLine[] {
  return text.trim().split('\n').map((t, i) => {
    let x = 10;
    const y = 10 + i * 40;
    const words = t.trim().split(/\s+/).map((w) => {
      const b = { x0: x, y0: y, x1: x + w.length * 10, y1: y + 20 };
      x = b.x1 + 8;
      return { text: w, conf, bbox: b };
    });
    return { text: t.trim(), conf, bbox: { x0: 10, y0: y, x1: x, y1: y + 20 }, words };
  });
}

const IJAZAH = (nama: string) => `
UNIVERSITAS GADJAH MADA
IJAZAH
Nomor: 12345/UGM/2020
Rektor Universitas Gadjah Mada menyatakan bahwa
${nama}
lahir di Bandar Lampung, tanggal 1 Maret 1998
telah menyelesaikan Program Studi Teknik Industri
dan kepadanya diberikan gelar Sarjana Teknik (S.T.)`;

describe('nama dari KTP dicari di ijazah', () => {
  it('menemukan nama yang sama dan mencatat format kapital serta apostrof', () => {
    const m = findNameInIjazah("ADIBA' NUR HASANAH", lines(IJAZAH("ADIBA' NUR HASANAH")));
    expect(m.found?.value).toBe("ADIBA' NUR HASANAH");
    expect(m.same).toBe(true);
    expect(m.format.join(' ')).toMatch(/kapital semua/);
    expect(m.format.join(' ')).toMatch(/apostrof/);
    expect(m.found?.bbox).not.toBeNull();
  });

  it('mengambil format ijazah (title case) walaupun KTP kapital semua', () => {
    const m = findNameInIjazah('JONI ISKANDAR', lines(IJAZAH('Joni Iskandar, S.T.')));
    expect(m.found?.value).toBe('Joni Iskandar');
    expect(m.same).toBe(true);
    expect(m.gelar).toBe('S.T.');
    expect(m.format.join(' ')).toMatch(/mengikuti ijazah/);
    expect(m.format.join(' ')).toMatch(/gelar "S\.T\."/);
  });

  it('spasi berbeda (Abdur Rahman di KTP, Abdurrahman di ijazah) tetap ditemukan dan ditandai beda', () => {
    const m = findNameInIjazah('ABDUR RAHMAN WAHID', lines(IJAZAH('ABDURRAHMAN WAHID')));
    expect(m.found?.value).toBe('ABDURRAHMAN WAHID');
    expect(m.same).toBe(false);
  });

  it('huruf yang hilang di KTP tetap ditemukan; teks ijazah menjadi acuan', () => {
    const m = findNameInIjazah('ARDIASYAH PUTRA', lines(IJAZAH('ARDIANSYAH PUTRA')));
    expect(m.found?.value).toBe('ARDIANSYAH PUTRA');
    expect(m.same).toBe(false);
    expect(m.sim).toBeGreaterThan(0.85);
  });

  it('nama terpotong ke baris berikutnya tetap ditemukan', () => {
    const m = findNameInIjazah('MUHAMMAD RAFI ALFARIZI NUGROHO', lines(IJAZAH('MUHAMMAD RAFI ALFARIZI\nNUGROHO')));
    expect(m.found?.value).toBe('MUHAMMAD RAFI ALFARIZI NUGROHO');
  });

  it('salah baca OCR kecil (1 untuk I) tidak menggagalkan pencarian', () => {
    const m = findNameInIjazah('JONI ISKANDAR', lines(IJAZAH('JONI 1SKANDAR')));
    expect(m.found).not.toBeNull();
    expect(m.found?.value).toBe('JONI ISKANDAR'); // angka 1 dikembalikan ke huruf I
  });

  it('tidak menebak jika nama KTP tidak ada di ijazah', () => {
    const m = findNameInIjazah('SITI AMINAH', lines(IJAZAH('JONI ISKANDAR')));
    expect(m.found).toBeNull();
  });

});
