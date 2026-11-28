import { describe, expect, it } from 'vitest';
import { item } from '../../src/core/result';
import { photoChecks } from '../../src/photo/checks';
import { exportJpeg, pixelAudit, prepare } from '../../src/photo/pipeline';
import { rules } from '../../src/rules';
import { parseCsv, toCsv } from '../../src/test-mode/csv';
import { bioReport, evalBioRow, normField, ocrReport, photoReport, type PhotoRun } from '../../src/test-mode/evaluate';
import { labelFromName, labelFromRow, parseBool, predictPhoto } from '../../src/test-mode/labels';
import { addObs, cer, emptyConfusion, frr, percentile, recall } from '../../src/test-mode/metrics';
import { timeSummary } from '../../src/test-mode/timeStudy';
import { fakeCodec, jsCropScale, synthPortrait, type SynthOpts } from '../fixtures/synth';

describe('CSV', () => {
  it('koma, titik koma, kutip, dan BOM', () => {
    expect(parseCsv('﻿file,latar_ok\na.jpg,1\n"b, c.jpg",0\n')).toEqual([{ file: 'a.jpg', latar_ok: '1' }, { file: 'b, c.jpg', latar_ok: '0' }]);
    expect(parseCsv('File;Latar_OK\r\na.jpg;ya\r\n')).toEqual([{ file: 'a.jpg', latar_ok: 'ya' }]);
  });
  it('ekspor dapat dibaca ulang', () => {
    const csv = toCsv([{ a: 'x, "y"', b: 0.5 }, { a: 'baris\nbaru', b: 2 }]);
    expect(parseCsv(csv)).toEqual([{ a: 'x, "y"', b: '0.5000' }, { a: 'baris\nbaru', b: '2' }]);
  });
});

describe('label kebenaran', () => {
  it('nilai boolean bahasa Indonesia', () => {
    expect([parseBool('1'), parseBool('ya'), parseBool('Sesuai'), parseBool('0'), parseBool('salah'), parseBool('')]).toEqual([true, true, true, false, false, null]);
  });
  it('dari baris CSV', () => {
    expect(labelFromRow({ file: 'a.jpg', latar_ok: '1', bahu_ok: '0', dasi_ok: '', profil: 'jilbab' })).toEqual({ file: 'a.jpg', ok: { latar: true, bahu: false }, profil: 'jilbab' });
  });
  it('dari nama file', () => {
    expect(labelFromName('ok_01.jpg')!.ok).toEqual({ latar: true, proporsi: true, bahu: true });
    expect(labelFromName('wanita-salah-latar+bahu_02.jpg')).toMatchObject({ ok: { latar: false, proporsi: true, bahu: false }, profil: 'wanita' });
    expect(labelFromName('foto_biasa.jpg')).toBeNull();
  });
  it('prediksi per aturan: wajib = Perbaiki, indikasi = Perhatikan', () => {
    const items = [item('latar', 'perbaiki', 'x', '', 'y'), item('dasi', 'perhatikan', 'x', '', 'y'), item('bahu', 'cek', 'x')];
    expect(predictPhoto(items, 'latar')).toBe(true);
    expect(predictPhoto(items, 'dasi')).toBe(true);
    expect(predictPhoto(items, 'bahu')).toBeNull();
    expect(predictPhoto(items, 'gigi')).toBeNull();
  });
});

describe('metrik', () => {
  it('recall dan FRR', () => {
    const c = emptyConfusion();
    for (const [t, p] of [[true, true], [true, true], [true, false], [false, false], [false, true], [false, false], [false, false], [false, false]] as const) addObs(c, t, p);
    expect(recall(c)).toBeCloseTo(2 / 3);
    expect(frr(c)).toBeCloseTo(1 / 5);
  });
  it('tidak dinilai dihitung sebagai tidak terdeteksi', () => {
    const c = emptyConfusion();
    addObs(c, true, null);
    expect(c).toMatchObject({ fn: 1, notAssessed: 1 });
  });
  it('p95 nearest-rank', () => {
    const xs = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(percentile(xs, 95)).toBe(19);
    expect(percentile([5], 95)).toBe(5);
    expect(percentile([], 95)).toBeNull();
  });
  it('CER', () => {
    expect(cer('ARDIASYAH', 'Ardiansyah')).toBeCloseTo(1 / 10);
    expect(cer('x', '')).toBe(1);
  });
});

describe('uji foto pada potret sintetis (alur sama dengan mode uji)', () => {
  const R = rules.photo;
  async function run(file: string, o: SynthOpts): Promise<PhotoRun> {
    const s = synthPortrait(o);
    const orig = { ...s.img, data: s.img.data.slice() };
    const t0 = performance.now();
    const p = prepare(s.img, [s.face], s.img.width, s.img.height, R.background.tolerance, R, jsCropScale(orig))!;
    const c = fakeCodec(p.out);
    const e = await exportJpeg(p, R, c.encode, c.decode);
    const audit = pixelAudit(p.out, p.mask, jsCropScale(orig)(p.geo.crop, p.geo.outW, p.geo.outH));
    return { label: labelFromName(file)!, items: photoChecks(p.m, e, R, 'pria'), ms: performance.now() - t0, faceFound: true, audit };
  }
  it('menghasilkan recall, FRR, dan audit piksel', async () => {
    const runs = [
      await run('ok_1.jpg', {}),
      await run('ok_2.jpg', { bg: [230, 230, 230] }),
      await run('salah-latar_3.jpg', { bg: [60, 120, 200] }),
      await run('salah-latar_4.jpg', { shadow: { gray: 175, dx: 150 } }),
      await run('salah-bahu_5.jpg', { bodyFrac: 1.3 }),
      await run('salah-bahu_6.jpg', { scale: 2.2, dy: -620 }),
    ];
    const rep = photoReport(runs);
    expect(recall(rep.perRule.latar)).toBe(1);
    expect(recall(rep.perRule.bahu)).toBe(1);
    expect(frr(rep.perRule.latar)).toBe(0);
    expect(rep.overall).toEqual({ correct: 2, rejected: 0 });
    // Audit: pemutihan tidak mengubah piksel di luar latar (pita tepi 2 px diabaikan).
    for (const r of runs.slice(0, 2)) expect(r.audit!.changed).toBe(0);
    expect(rep.autoFix.passed).toBe(2);
    expect(rep.timeMs.p95).not.toBeNull();
  }, 30_000); // enam potret sintetis diproses penuh; beri ruang saat CPU sibuk (CI)
});

describe('uji isian biodata (DR-01 nama/TTL, LinkedIn)', () => {
  const rows = parseCsv(
    'id,nama_isian,nama_ijazah,tempat_isian,tempat_ijazah,tanggal_isian,tanggal_ijazah,nik,linkedin,nama_ok,ttl_ok,linkedin_ok,nik_ok\n' +
    'B01,Ardiasyah Putra,ARDIANSYAH PUTRA,Bandar Lampung,BANDAR LAMPUNG,01-03-1985,1 Maret 1985,1871010103850001,https://www.linkedin.com/in/ardiansyah-putra/,0,1,1,1\n' +
    'B02,Siti Aminah,SITI AMINAH,Lampung,BANDAR LAMPUNG,01-05-1985,1 Maret 1985,187101410385000,http://www.linkedin.com,1,0,0,0\n' +
    "B03,Adiba' Nur,ADIBA' NUR,Makkah,MAKKAH,17-08-1990,17 Agustus 1990,3404015708900001,linkedin.com/in/adiba-nur,1,1,1,1\n");
  const res = rows.map(evalBioRow);
  it('mendeteksi kesalahan umum dan meloloskan isian yang benar', () => {
    expect(res[0].pred).toMatchObject({ nama: true, ttl: false, linkedin: false, nik: false });
    expect(res[1].pred).toMatchObject({ nama: false, ttl: true, linkedin: true, nik: true });
    expect(res[2].pred).toMatchObject({ nama: false, ttl: false, linkedin: false, nik: false });
    const rep = bioReport(res);
    for (const k of ['nama', 'ttl', 'linkedin', 'nik']) { expect(recall(rep[k]), k).toBe(1); expect(frr(rep[k]), k).toBe(0); }
  });
});

describe('uji OCR', () => {
  it('normalisasi ke format SIMASTER sebelum dibandingkan', () => {
    expect(normField('nama', 'ADIBA NUR, S.T.')).toBe('Adiba Nur');
    expect(normField('tanggal', '1 Maret 1985')).toBe('01-03-1985');
    expect(normField('nik', '3404 0141 0385 0001')).toBe('3404014103850001');
  });
  it('akurasi tepat-sama dan CER per isian', () => {
    const rep = ocrReport([
      { file: 'a', jenis: 'ktp', truth: { nama: 'ADIBA NUR', nik: '3404014103850001', tanggal: '01-03-1985' }, pred: { nama: 'ADIBA NUR', nik: '3404014103850007', tanggal: '1985-03-01' }, ms: 1000 },
      { file: 'b', jenis: 'ijazah', truth: { nama: 'Ardiansyah' }, pred: { nama: 'ARDIASYAH' }, ms: 3000 },
    ]);
    expect(rep.fields.nama).toMatchObject({ n: 2, exact: 1 });
    expect(rep.fields.nik).toMatchObject({ n: 1, exact: 0 });
    expect(rep.fields.tanggal).toMatchObject({ n: 1, exact: 1 });
    expect(rep.fields.nama.cerMean).toBeCloseTo(0.05);
  });
});

describe('studi waktu (DR-05)', () => {
  it('menit per penguji dan masalah heuristik berskor ≥ 3', () => {
    const s = timeSummary(
      [{ penguji: 'P01', mulai: 0, selesai: 4 * 60000, catatan: '' }, { penguji: 'P02', mulai: 0, selesai: 6 * 60000, catatan: '' }],
      [{ penguji: 'P01', heuristik: '1', masalah: 'x', skor: 3 }, { penguji: 'P02', heuristik: '2', masalah: 'y', skor: 1 }]);
    expect(s).toMatchObject({ n: 2, meanMin: 5, withinTarget: 1, severe: 1 });
  });
});
