import { describe, expect, it } from 'vitest';
import { classify } from '../../src/ocr/classify';
import { parseIjazah } from '../../src/ocr/ijazahParser';
import { parseKtp } from '../../src/ocr/ktpParser';
import type { OcrLine } from '../../src/ocr/types';

/** Mengubah teks menjadi baris OCR tiruan (kata, kotak, keyakinan). Data fiktif. */
function lines(text: string, conf = 92, heights: Record<number, number> = {}): OcrLine[] {
  return text.trim().split('\n').map((t, i) => {
    let x = 10;
    const h = heights[i] ?? 20, y = 10 + i * 40;
    const words = t.trim().split(/\s+/).map((w) => {
      const b = { x0: x, y0: y, x1: x + w.length * 10, y1: y + h };
      x = b.x1 + 8;
      return { text: w, conf, bbox: b };
    });
    return { text: t.trim(), conf, bbox: { x0: 10, y0: y, x1: x, y1: y + h }, words };
  });
}

/**
 * Baris OCR tiruan dengan geometri e-KTP (kartu 1600 px): kop di tengah kartu, label di kiri,
 * titik dua di x 440, nilai mulai x 465, baris lanjutan di kolom nilai. Data fiktif.
 */
function ktpLines(text: string, conf = 92): OcrLine[] {
  const CW = 16, GAP = 12, H = 30;
  const word = (t: string, x: number, y: number, c = conf) => ({ text: t, conf: c, bbox: { x0: x, y0: y, x1: x + t.length * CW, y1: y + H } });
  const place = (ts: string[], x: number, y: number) => { const out = []; for (const t of ts) { const w = word(t, x, y); out.push(w); x = w.bbox.x1 + GAP; } return out; };
  return text.trim().split('\n').map((raw, i) => {
    const t = raw.trim(), y = 60 + i * 52;
    let words;
    if (/^(PROVINSI|KABUPATEN|KOTA)\b/.test(t)) {
      const ts = t.split(/\s+/), w = ts.join(' ').length * CW;
      words = place(ts, 800 - w / 2, y);
    } else if (t.includes(':')) {
      const [label, ...rest] = t.split(':');
      const indent = /^(RT\/RW|Kel\/Desa|Kecamatan)/.test(label.trim()) ? 90 : 48;
      words = [...place(label.trim().split(/\s+/), indent, y), word(':', 440, y), ...place(rest.join(':').trim().split(/\s+/).filter(Boolean), 465, y)];
    } else words = place(t.split(/\s+/), 465, y);
    const x1 = Math.max(...words.map((w) => w.bbox.x1));
    return { text: t, conf, bbox: { x0: words[0].bbox.x0, y0: y, x1, y1: y + H }, words };
  });
}

const KTP = `
PROVINSI DAERAH ISTIMEWA YOGYAKARTA
KABUPATEN SLEMAN
NIK : 3404014103850001
Nama : ADIBA' NUR HASANAH
Tempat/Tgl Lahir : BANDAR LAMPUNG, 01-03-1985
Jenis Kelamin : PEREMPUAN Gol. Darah : O
Alamat : JL. KALIURANG KM 5 NO. 12
RT/RW : 001/002
Kel/Desa : CATURTUNGGAL
Kecamatan : DEPOK
Agama : ISLAM
Status Perkawinan : BELUM KAWIN
Pekerjaan : PELAJAR/MAHASISWA
Kewarganegaraan : WNI
Berlaku Hingga : SEUMUR HIDUP`;

describe('parser KTP', () => {
  const k = parseKtp(ktpLines(KTP));
  it('mengambil NIK, nama, TTL, alamat, kewarganegaraan', () => {
    expect(k.nik?.value).toBe('3404014103850001');
    expect(k.nama?.value).toBe("ADIBA' NUR HASANAH");
    expect(k.tempat?.value).toBe('BANDAR LAMPUNG');
    expect(k.tanggal?.value).toEqual({ y: 1985, m: 3, d: 1 });
    // Hanya empat baris KTP (Alamat, RT/RW, Kel/Desa, Kecamatan); tanpa kabupaten/kota dan provinsi dari kop.
    expect(k.alamat?.value).toBe('Jl. Kaliurang Km 5 No. 12, RT 001/RW 002, Caturtunggal, Depok');
    expect(k.kewarganegaraan?.value).toBe('WNI');
    expect(k.nama?.bbox).not.toBeNull();
  });
  it('minimisasi data: agama, status, pekerjaan, golongan darah, jenis kelamin tidak diambil', () => {
    const s = JSON.stringify(k);
    for (const w of ['ISLAM', 'KAWIN', 'PELAJAR', 'PEREMPUAN', 'SEUMUR', 'Darah']) expect(s).not.toContain(w);
    expect(Object.keys(k).sort()).toEqual(['alamat', 'kewarganegaraan', 'nama', 'nik', 'tanggal', 'tempat']);
  });
  it('toleran salah baca OCR (label dan NIK)', () => {
    const noisy = KTP.replace('NIK : 3404014103850001', 'NlK : 34O4O14IO385OOO1').replace('Tempat/Tgl Lahir', 'Tempat/Tgi Lahir').replace('Kewarganegaraan : WNI', 'Kewarganegaraan : WN1');
    const n = parseKtp(ktpLines(noisy));
    expect(n.nik?.value).toBe('3404014103850001');
    expect(n.tempat?.value).toBe('BANDAR LAMPUNG');
    expect(n.kewarganegaraan?.value).toBe('WNI');
  });
  it('alamat yang terpotong ke baris berikutnya digabung', () => {
    const t = KTP.replace('Alamat : JL. KALIURANG KM 5 NO. 12', 'Alamat : JL. KALIURANG KM 5\nGG. MELATI NO. 12');
    expect(parseKtp(ktpLines(t)).alamat?.value).toBe('Jl. Kaliurang Km 5 Gg. Melati No. 12, RT 001/RW 002, Caturtunggal, Depok');
  });
});

describe('parser ijazah', () => {
  it('pola "lahir di … pada tanggal …" dan nama setelah "kepada"', () => {
    const d = parseIjazah(lines(`
UNIVERSITAS CONTOH NUSANTARA
IJAZAH
Diberikan kepada
ARDIANSYAH PUTRA
lahir di Bandar Lampung pada tanggal 1 Maret 1985
telah menyelesaikan program Sarjana Teknik`));
    expect(d.nama[0].value).toBe('ARDIANSYAH PUTRA');
    expect(d.tempat[0].value).toBe('Bandar Lampung');
    expect(d.tanggal[0].value).toEqual({ y: 1985, m: 3, d: 1 });
  });
  it('pola "Tempat dan Tanggal Lahir :" dengan label Nama', () => {
    const d = parseIjazah(lines(`
INSTITUT TEKNOLOGI CONTOH
Nama : SITI NUR HALIZA
Tempat dan Tanggal Lahir : Makkah, 17 Agustus 1990
NIM : 12345`));
    expect(d.nama[0].value).toBe('SITI NUR HALIZA');
    expect(d.tempat[0].value).toBe('Makkah');
    expect(d.tanggal[0].value).toEqual({ y: 1990, m: 8, d: 17 });
  });
  it('pola terpotong antarbaris tetap terbaca', () => {
    const d = parseIjazah(lines(`
menyatakan bahwa
ABDUR RAHMAN
lahir di Kota Palembang
pada tanggal 5 Januari 1992`));
    expect(d.tempat[0].value).toBe('Kota Palembang');
    expect(d.tanggal[0].value).toEqual({ y: 1992, m: 1, d: 5 });
    expect(d.nama[0].value).toBe('ABDUR RAHMAN');
  });
  it('tanpa penanda: baris paling menonjol jadi kandidat, dengan keyakinan lebih rendah', () => {
    const d = parseIjazah(lines(`
UNIVERSITAS CONTOH
JONI ISKANDAR
Sarjana Teknik`, 92, { 1: 48 }));
    expect(d.nama[0].value).toBe('JONI ISKANDAR');
    expect(d.nama[0].conf).toBeLessThan(92);
  });
});

describe('klasifikasi dokumen (peringatan, bukan pemblokiran)', () => {
  it('KTP dikenali, termasuk pekerjaan PELAJAR/MAHASISWA (bukan kartu mahasiswa)', () => {
    expect(classify('ktp', { lines: ktpLines(KTP) })[0].status).toBe('lolos');
  });
  it('kartu tanda mahasiswa diunggah sebagai KTP', () => {
    const r = classify('ktp', { lines: lines('KARTU TANDA MAHASISWA\nUNIVERSITAS CONTOH\nNIM 12/345678/TK/12345') });
    expect(r[0].title).toContain('mahasiswa');
  });
  it('Kartu Keluarga diunggah sebagai KTP', () => {
    const r = classify('ktp', { lines: lines('KARTU KELUARGA\nNo. 3404012345678901\nNama Kepala Keluarga : JONI') });
    expect(r[0].status).toBe('perhatikan');
    expect(r[0].title).toContain('Kartu Keluarga');
  });
  it('ijazah S2 diunggah sebagai ijazah S1', () => {
    const r = classify('ijazah', { lines: lines('UNIVERSITAS CONTOH\nIJAZAH\nMAGISTER TEKNIK\nJONI ISKANDAR') });
    expect(r.some((i) => i.title.includes('S2/S3'))).toBe(true);
  });
  it('ijazah S1 dengan penandatangan bergelar M.T., M.Eng., dan Dr. tidak dianggap S2/S3', () => {
    const r = classify('ijazah', { lines: lines(`UNIVERSITAS CONTOH NUSANTARA
IJAZAH
diberikan gelar Sarjana Teknik (S.T.)
JONI ISKANDAR
Dekan
Ir. Budi Santoso, S.T., M.T.
Rektor
Prof. Dr. Ani Lestari, M.Eng., M.Sc.`) });
    expect(r.some((i) => i.title.includes('S2/S3'))).toBe(false);
    expect(r[0].status).toBe('lolos');
  });
  it('ijazah magister dari Sekolah Pascasarjana tetap diperingatkan (PASCASARJANA bukan sarjana)', () => {
    const r = classify('ijazah', { lines: lines('UNIVERSITAS CONTOH\nSEKOLAH PASCASARJANA\nIJAZAH\ngelar Magister Teknik (M.T.)\nJONI ISKANDAR') });
    expect(r.some((i) => i.title.includes('S2/S3'))).toBe(true);
  });
  it('ijazah terjemahan', () => {
    const r = classify('ijazah', { lines: lines('TRANSLATION OF DIPLOMA\nBACHELOR OF ENGINEERING\nsworn translator') });
    expect(r.some((i) => i.title.includes('terjemahan'))).toBe(true);
  });
  it('ijazah luar negeri tanpa penyetaraan', () => {
    const r = classify('ijazah', { lines: lines('UNIVERSITY OF SOMEWHERE\nBACHELOR OF SCIENCE\nhas been conferred the degree') });
    expect(r.some((i) => i.title.includes('penyetaraan'))).toBe(true);
  });
  it('SKL S1 tanpa kata profesi', () => {
    const r = classify('skl', { lines: lines('SURAT KETERANGAN LULUS\nPROGRAM SARJANA TEKNIK SIPIL\nyang bersangkutan telah lulus') });
    expect(r[0].title).toContain('S1');
  });
  it('SKL Profesi Insinyur dikenali', () => {
    expect(classify('skl', { lines: lines('SURAT KETERANGAN LULUS\nPROGRAM STUDI PROGRAM PROFESI INSINYUR\nFakultas Teknik') })[0].status).toBe('lolos');
  });
  it('teks terlalu sedikit → Cek sendiri', () => {
    expect(classify('ktp', { lines: lines('abc') })[0].status).toBe('cek');
  });
  it('setiap Perhatikan disertai langkah perbaikan (DR-07)', () => {
    const r = classify('ktp', { lines: lines('KARTU KELUARGA\nKEPALA KELUARGA JONI ISKANDAR\nalamat lengkap di sini') });
    for (const i of r.filter((x) => x.status === 'perhatikan')) expect(i.fix).toBeTruthy();
  });
});
