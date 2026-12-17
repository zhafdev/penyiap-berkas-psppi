import { describe, expect, it } from 'vitest';
import { ktpLayout, planCrops } from '../../src/ocr/ktpLayout';
import { parseKtp } from '../../src/ocr/ktpParser';
import { cleanValueWords, decideNik, decideRtRw, formatAlamat, formatAlamatPart, letterFix, parseRtRw, pickText, voteDigits } from '../../src/ocr/ktpRefine';
import type { OcrLine, OcrWord } from '../../src/ocr/types';

/** Semua data di berkas ini fiktif. */
const W = (text: string, x0: number, y0: number, conf = 90, h = 30): OcrWord =>
  ({ text, conf, bbox: { x0, y0, x1: x0 + Math.max(1, text.length) * 16, y1: y0 + h } });

/**
 * KTP tiruan dengan geometri e-KTP (kartu 1600 px, pas foto mulai x 1110). `extra` menambah
 * kata pada baris tertentu, misalnya sampah dari motif latar atau pas foto.
 */
function card(rows: [string, string][], extra: Record<string, OcrWord[]> = {}, header = true): OcrLine[] {
  const lines: OcrLine[] = [];
  const mk = (words: OcrWord[]): OcrLine => ({
    text: words.map((w) => w.text).join(' '), conf: 90, words,
    bbox: { x0: Math.min(...words.map((w) => w.bbox.x0)), y0: Math.min(...words.map((w) => w.bbox.y0)), x1: Math.max(...words.map((w) => w.bbox.x1)), y1: Math.max(...words.map((w) => w.bbox.y1)) },
  });
  if (header) {
    lines.push(mk([W('PROVINSI', 600, 50), W('JAWA', 744, 50), W('BARAT', 820, 50)]));
    lines.push(mk([W('KABUPATEN', 560, 102), W('SUMEDANG', 720, 102)]));
  }
  rows.forEach(([label, value], i) => {
    const y = 180 + i * 52;
    const indent = /^(RT\/RW|Kel\/Desa|Kecamatan)$/.test(label) ? 90 : 48;
    const ws: OcrWord[] = [];
    let x = indent;
    for (const t of label.split(' ')) { const w = W(t, x, y); ws.push(w); x = w.bbox.x1 + 12; }
    ws.push(W(':', 440, y));
    x = 465;
    for (const t of value.split(' ').filter(Boolean)) { const w = W(t, x, y); ws.push(w); x = w.bbox.x1 + 12; }
    ws.push(...(extra[label] ?? []).map((w) => ({ ...w, bbox: { ...w.bbox, y0: y + (w.bbox.y0 - 0), y1: y + w.bbox.y1 } })));
    lines.push(mk(ws));
  });
  return lines;
}

const ROWS: [string, string][] = [
  ['NIK', '3211065609950006'], ['Nama', 'RINA MARLINA PUTRI'], ['Tempat/Tgl Lahir', 'SUMEDANG, 16-09-1995'],
  ['Jenis Kelamin', 'PEREMPUAN'], ['Alamat', 'KP.CIBODAS HILIR'], ['RT/RW', '001/009'], ['Kel/Desa', 'SUKAJADI'],
  ['Kecamatan', 'TANJUNGSARI'], ['Agama', 'ISLAM'], ['Status Perkawinan', 'BELUM KAWIN'], ['Pekerjaan', 'KARYAWAN SWASTA'],
  ['Kewarganegaraan', 'WNI'], ['Berlaku Hingga', 'SEUMUR HIDUP'],
];

describe('format alamat', () => {
  it('singkatan di awal dirapikan: KP.CUKANG, KP. CUKANG, KP CUKANG → Kp. Cukang', () => {
    for (const s of ['KP.CUKANG', 'KP. CUKANG', 'KP CUKANG', 'kp.cukang', 'KP,CUKANG', 'KP:CUKANG', 'KP·CUKANG', 'KP . CUKANG', 'KP．CUKANG']) expect(formatAlamatPart(s)).toBe('Kp. Cukang');
    expect(formatAlamatPart('KPU JLAN')).toBe('Kpu Jlan');
  });
  it('Jl., Gg., Dsn., Ds., Perum. juga dirapikan; RT, RW, Romawi, dan nomor berhuruf tetap kapital', () => {
    expect(formatAlamatPart('JL.MERDEKA GG.MELATI NO. 12A')).toBe('Jl. Merdeka Gg. Melati No. 12A');
    expect(formatAlamatPart('DSN.KRAJAN DS SUKAMAJU')).toBe('Dsn. Krajan Ds. Sukamaju');
    expect(formatAlamatPart('PERUM GRIYA ASRI II BLOK A2')).toBe('Perum. Griya Asri II Blok A2');
    expect(formatAlamatPart('JL. ANGGREK RT 01 RW 02')).toBe('Jl. Anggrek RT 01 RW 02');
    expect(formatAlamatPart('ORO-ORO DOWO')).toBe('Oro-Oro Dowo');
  });
  it('hanya empat baris KTP, tanpa kabupaten/kota dan provinsi; bagian kosong dilewati', () => {
    expect(formatAlamat({ alamat: 'KP.CIBODAS HILIR', rt: '001', rw: '009', kelDesa: 'SUKAJADI', kecamatan: 'TANJUNGSARI' }))
      .toBe('Kp. Cibodas Hilir, RT 001/RW 009, Sukajadi, Tanjungsari');
    expect(formatAlamat({ alamat: 'KP.CIBODAS HILIR', kelDesa: '', kecamatan: 'TANJUNGSARI' })).toBe('Kp. Cibodas Hilir, Tanjungsari');
    expect(formatAlamat({ rt: '1', rw: '9' })).toBe('RT 001/RW 009');
  });
});

describe('sampah pada nilai KTP', () => {
  const opt = { rightLimit: 1100, lineH: 30, valueLeft: 465 };
  it('kata di area pas foto, simbol saja, dan kata yang terpisah jauh dibuang', () => {
    const ws = [W('KP.CIBODAS', 465, 0), W('HILIR', 641, 0), W('Wr', 820, 0, 40), W('|', 870, 0, 20), W('Gy', 1150, 0, 50), W('=r,', 1200, 0, 30)];
    expect(cleanValueWords(ws, opt).map((w) => w.text)).toEqual(['KP.CIBODAS', 'HILIR']);
  });
  it('kata pendek yang sah tetap ada: KP, NO, 5, A2, II', () => {
    const ws = [W('KP', 465, 0, 20), W('SUKA', 509, 0), W('NO', 585, 0, 25), W('5', 629, 0, 25), W('BLOK', 657, 0), W('A2', 733, 0, 25), W('II', 777, 0, 25)];
    expect(cleanValueWords(ws, opt).map((w) => w.text)).toEqual(['KP', 'SUKA', 'NO', '5', 'BLOK', 'A2', 'II']);
  });
  it('kata yang tingginya tidak wajar dibanding barisnya dibuang', () => {
    const ws = [W('SUKAJADI', 465, 0), W('JL', 610, 0), W('X', 650, -30, 80, 95)];
    expect(cleanValueWords(ws, opt).map((w) => w.text)).toEqual(['SUKAJADI', 'JL']);
  });
  it('alamat dari KTP tiruan: sampah di kanan baris terbuang, kotak asal tidak sampai ke pas foto', () => {
    const k = parseKtp(card(ROWS, {
      Alamat: [W('Wr', 820, 0, 35), W('|', 880, 0, 10)],
      'Kel/Desa': [W('|', 700, 0, 10), W('Gy', 1180, 0, 40), W('|', 1230, 0, 10)],
      Kecamatan: [W('=r,', 1130, 0, 30), W('F,', 1200, 0, 30)],
    }));
    expect(k.alamat?.value).toBe('Kp. Cibodas Hilir, RT 001/RW 009, Sukajadi, Tanjungsari');
    expect(k.alamat!.bbox!.x1).toBeLessThan(1110);
  });
  it('baris yang tidak terbaca dilewati, tidak ditebak', () => {
    const rows = ROWS.map(([l, v]) => [l, l === 'Kel/Desa' ? '' : v] as [string, string]);
    expect(parseKtp(card(rows)).alamat?.value).toBe('Kp. Cibodas Hilir, RT 001/RW 009, Tanjungsari');
  });
});

describe('voting digit', () => {
  it('semua bacaan sepakat: nilai dipakai, keyakinan tinggi, tidak perlu cek ulang', () => {
    const d = decideNik([1, 2, 3].map(() => ({ digits: '3211065609950006', conf: 90 })), { y: 1995, m: 9, d: 16 });
    expect(d).toMatchObject({ value: '3211065609950006', review: false });
    expect(d!.conf).toBeGreaterThanOrEqual(90);
  });
  it('bacaan yang konsisten tidak pernah berkeyakinan 0%, walaupun keyakinan OCR 0', () => {
    const d = decideNik([1, 2, 3].map(() => ({ digits: '3211065609950006', conf: 0 })), null);
    expect(d!.conf).toBeGreaterThan(0);
  });
  it('tidak sepakat: mayoritas per digit dipakai dan wajib cek ulang', () => {
    const d = decideNik([
      { digits: '3211065609950006', conf: 85 }, { digits: '3211065609950006', conf: 80 }, { digits: '3211055609950006', conf: 70 },
    ], null);
    expect(d).toMatchObject({ value: '3211065609950006', review: true });
    const v = voteDigits([{ digits: '0019', conf: 80 }, { digits: '0018', conf: 80 }, { digits: '0019', conf: 80 }], 4)!;
    expect(v.value).toBe('0019');
    expect(v.agree).toBe(false);
    expect(v.agreement).toBeLessThan(1);
  });
  it('tanggal lahir memilih di antara kandidat yang benar-benar terbaca', () => {
    // Posisi tanggal (digit 7–8) seri 5 lawan 6; tanggal lahir 16 → pilih 56 (16 + 40) karena kandidat 6 memang terbaca.
    const d = decideNik([{ digits: '3211065509950006', conf: 80 }, { digits: '3211065609950006', conf: 80 }], { y: 1995, m: 9, d: 16 });
    expect(d!.value).toBe('3211065609950006');
    expect(d!.review).toBe(true);
  });
  it('tanggal lahir tidak pernah membuat digit yang tidak ada di kandidat', () => {
    const reads = [1, 2, 3].map(() => ({ digits: '3211065509950006', conf: 90 }));
    const d = decideNik(reads, { y: 1995, m: 9, d: 16 })!;
    expect(d.value).toBe('3211065509950006');
    expect(d.review).toBe(true);
    expect(d.reason).toMatch(/tidak cocok/);
  });
  it('NIK selain 16 digit tidak ikut voting', () => {
    expect(decideNik([{ digits: '321106560995006', conf: 90 }], null)).toBeNull();
  });
  it('RT/RW dari beberapa bacaan; 008 lawan 009 diputuskan mayoritas dan ditandai cek ulang', () => {
    expect(parseRtRw('001/009')).toEqual(['001', '009']);
    expect(parseRtRw('1 / 9')).toEqual(['001', '009']);
    expect(parseRtRw('001009')).toEqual(['001', '009']);
    expect(decideRtRw([{ text: '001/009', conf: 80 }, { text: '001/008', conf: 80 }, { text: '001/009', conf: 80 }]))
      .toMatchObject({ rt: '001', rw: '009', review: true });
    expect(decideRtRw([{ text: '001/009', conf: 80 }, { text: '001/009', conf: 85 }, { text: '001/009', conf: 90 }]))
      .toMatchObject({ rt: '001', rw: '009', review: false });
  });
});

describe('geometri kartu dan potongan area nilai', () => {
  it('batas kanan sebelum pas foto, dari kop dan posisi label (bukan angka tetap)', () => {
    const L = ktpLayout(card(ROWS))!;
    expect(L.rightLimit).toBeGreaterThan(1000);
    expect(L.rightLimit).toBeLessThan(1110);
    // Skala lain: kartu yang sama setengah ukurannya → batasnya ikut setengah.
    const half = card(ROWS).map((l) => ({ ...l, bbox: sc(l.bbox), words: l.words.map((w) => ({ ...w, bbox: sc(w.bbox) })) }));
    expect(ktpLayout(half)!.rightLimit).toBeCloseTo(L.rightLimit / 2, 0);
  });
  it('potongan dimulai setelah titik dua dan tidak memuat baris tetangga', () => {
    const lines = card(ROWS);
    const L = ktpLayout(lines)!;
    const plans = planCrops(L, lines);
    const by = Object.fromEntries(plans.map((p) => [p.key, p.rect]));
    expect(Object.keys(by).sort()).toEqual(['alamat', 'kecamatan', 'keldesa', 'nik', 'rtrw']);
    for (const r of Object.values(by)) { expect(r.x0).toBeGreaterThan(440 + 16); expect(r.x1).toBeLessThan(1110); }
    // RT/RW (y 440–470): tidak sampai ke alamat (y 388–418) maupun Kel/Desa (y 492–522).
    expect(by.rtrw.y0).toBeGreaterThan(418);
    expect(by.rtrw.y1).toBeLessThan(492);
    expect(by.alamat.y1).toBeLessThan(440);
  });
  it('baris yang labelnya tidak terbaca diperkirakan dari jarak antarbaris, walaupun ada satu label yang meleset', () => {
    // Label RT/RW tidak terbaca; baris Agama tergeser (salah posisi) dan harus diabaikan sebagai pencilan.
    const lines = card(ROWS).filter((l) => !/^RT\/RW/.test(l.text))
      .map((l) => (/^Agama/.test(l.text) ? { ...l, words: l.words.map((w) => ({ ...w, bbox: { ...w.bbox, y0: w.bbox.y0 + 22, y1: w.bbox.y1 + 22 } })) } : l));
    const L = ktpLayout(lines)!;
    const rt = planCrops(L, lines).find((p) => p.key === 'rtrw')!;
    expect(rt).toBeTruthy();
    expect((rt.rect.y0 + rt.rect.y1) / 2).toBeCloseTo(180 + 5 * 52 + 15, -1);
  });
});

function sc(b: { x0: number; y0: number; x1: number; y1: number }) { return { x0: b.x0 / 2, y0: b.y0 / 2, x1: b.x1 / 2, y1: b.y1 / 2 }; }


describe('sisa titik dua dan koreksi huruf', () => {
  it('titik dua yang terbaca "7" di depan nilai dibuang, tetapi inisial kapital pada nama tetap', () => {
    const rows = ROWS.map(([l, v]) => [l, l === 'Alamat' ? `7 ${v}` : l === 'Nama' ? 'M. FAJAR NUGRAHA' : v] as [string, string]);
    const k = parseKtp(card(rows));
    expect(k.alamat?.value).toBe('Kp. Cibodas Hilir, RT 001/RW 009, Sukajadi, Tanjungsari');
    expect(k.nama?.value).toBe('M. FAJAR NUGRAHA');
  });
  it('angka atau simbol di dalam kata huruf dikoreksi; nomor alamat tidak berubah', () => {
    expect(letterFix('C18ODAS')).toBe('CIBODAS');
    expect(letterFix('SUKAJAD!')).toBe('SUKAJADI');
    for (const t of ['12A', 'A2', 'KM5', '001/009']) expect(letterFix(t)).toBe(t);
  });
  it('garis miring RT/RW yang terbaca 7 atau 1', () => {
    expect(parseRtRw('0017009')).toEqual(['001', '009']);
    expect(parseRtRw('0011009')).toEqual(['001', '009']);
  });
  it('konsensus teks antarvarian; seri diputuskan keyakinan', () => {
    expect(pickText([{ text: 'SUKAJADI', conf: 40 }, { text: 'SUKAADY', conf: 60 }, { text: 'SUKAJADI', conf: 50 }, { text: '', conf: 0 }]))
      .toMatchObject({ text: 'SUKAJADI', votes: 2, of: 3 });
  });
});
