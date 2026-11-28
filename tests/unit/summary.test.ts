import { describe, expect, it } from 'vitest';
import { item } from '../../src/core/result';
import { rules } from '../../src/rules';
import { parseSaved, STORAGE_KEY } from '../../src/ui/persist';
import { tallyOf, type Section } from '../../src/ui/store';

const sec = (title: string, p: Partial<Section> = {}): Section => ({ title, anchor: title.toLowerCase(), items: [], missing: [], manual: [], ...p });

describe('ringkasan status', () => {
  it('siap unggah hanya jika tidak ada Perbaiki, semua wajib terisi, semua centang dicentang', () => {
    const ok = [sec('A', { items: [item('x', 'lolos', 'ok')], manual: [{ key: 'a', label: 'a', done: true }] })];
    expect(tallyOf(ok).ready).toBe(true);
    expect(tallyOf([sec('A', { items: [item('x', 'perbaiki', 'salah', undefined, 'betulkan')] })]).ready).toBe(false);
    expect(tallyOf([sec('A', { missing: ['NIK'] })]).ready).toBe(false);
    expect(tallyOf([sec('A', { manual: [{ key: 'a', label: 'a', done: false }] })]).ready).toBe(false);
    expect(tallyOf([]).ready).toBe(false);
  });
  it('Perhatikan dan Cek sendiri (otomatis) tidak memblokir', () => {
    const t = tallyOf([sec('A', { items: [item('x', 'perhatikan', 'indikasi', undefined, 'cek'), item('y', 'cek', 'cek')] })]);
    expect(t.ready).toBe(true);
    expect(t.perbaiki).toBe(0);
  });
  it('menghitung per jenis dan menunjuk bagian pertama yang belum beres', () => {
    const t = tallyOf([
      sec('Ijazah S1'),
      sec('Foto formal', { items: [item('latar', 'perbaiki', 'Latar tidak putih', undefined, 'foto ulang')], missing: ['Jenis pakaian'] }),
      sec('Biodata', { missing: ['NIK', 'Nama ayah'], manual: [{ key: 'b', label: 'b', done: false }, { key: 'c', label: 'c', done: true }] }),
    ]);
    expect(t).toMatchObject({ perbaiki: 1, belum: 3, cek: 1, cekTotal: 2, ready: false, firstAnchor: 'foto formal' });
    expect(t.issues.map((i) => i.title)).toEqual(['Foto formal', 'Biodata']);
    expect(t.issues[1].openManual).toEqual(['b']);
  });
});

describe('penyimpanan opsional di perangkat', () => {
  const good = { v: 1, savedAt: '2026-11-28T10:00:00Z', fields: { nama: 'Joni Iskandar', nik: '3471010101900001' }, checks: { 'foto-0': true }, profil: 'pria', revisi: false };
  it('kunci penyimpanan tetap', () => {
    expect(STORAGE_KEY).toBe('penyiap-berkas-psppi');
  });
  it('membaca data yang valid', () => {
    expect(parseSaved(JSON.stringify(good))).toEqual(good);
  });
  it('menolak JSON rusak, versi lain, dan kosong', () => {
    expect(parseSaved(null)).toBeNull();
    expect(parseSaved('{bukan json')).toBeNull();
    expect(parseSaved(JSON.stringify({ ...good, v: 99 }))).toBeNull();
  });
  it('membuang kunci dan tipe yang tidak dikenal, memotong nilai panjang', () => {
    const s = parseSaved(JSON.stringify({ ...good, fields: { nama: 'x'.repeat(5000), 'bad key!': 'y', nik: 123 }, checks: { a: 'ya', b: true }, profil: '<script>', extra: { foto: 'data:image' } }))!;
    expect(s.fields.nama.length).toBe(2000);
    expect(Object.keys(s.fields)).toEqual(['nama']);
    expect(s.checks).toEqual({ b: true });
    expect(s.profil).toBeNull();
    expect('extra' in s).toBe(false);
  });
});

describe('langkah SIMASTER di rules.json', () => {
  it('memuat langkah memanggil berkas di biodata dan simpan-dan-lanjut', () => {
    const ids = rules.simaster.steps.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(['unggah-dms', 'panggil', 'foto', 'simpan']));
    expect(rules.simaster.revisionSteps[0].text).toContain('Google Sheet');
  });
});
