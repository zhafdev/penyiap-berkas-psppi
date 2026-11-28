import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { docChecks } from '../../src/docs/checks';
import { fitUnder } from '../../src/docs/fit';
import { buildPdf } from '../../src/docs/pdf';
import { attempts, longSideAt, pageBounds } from '../../src/docs/plan';
import { fileName, slugName } from '../../src/core/naming';
import { rules } from '../../src/rules';

const D = rules.documents;
// JPEG 1×1 minimal (cukup untuk pdf-lib membaca ukuran).
const JPEG = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='), (c) => c.charCodeAt(0));

describe('batas resolusi dokumen', () => {
  it('A4 (ijazah) dari foto HP 4000 px: mulai 200 dpi, lantai 150 dpi', () => {
    const b = pageBounds({ srcLong: 4000, inches: null }, 'ijazah', D);
    expect(b.start).toBe(Math.round(200 * 11.69));
    expect(b.floor).toBe(Math.round(150 * 11.69));
  });
  it('sumber kecil tidak diperbesar', () => {
    const b = pageBounds({ srcLong: 1200, inches: null }, 'ijazah', D);
    expect(b.start).toBe(1200);
    expect(b.floor).toBe(1200);
  });
  it('KTP: lantai tetap minimal 1600 px', () => {
    const b = pageBounds({ srcLong: 3000, inches: null }, 'ktp', D);
    expect(b.floor).toBe(1600);
    expect(b.start).toBe(1600);
  });
  it('ukuran fisik dari PDF dipakai jika ada', () => {
    const b = pageBounds({ srcLong: 3000, inches: 14 }, 'ijazah', D);
    expect(b.start).toBe(2800);
  });
});

describe('urutan percobaan kompresi', () => {
  it('kualitas turun dulu, lalu resolusi, tidak pernah di bawah lantai', () => {
    const bounds = [pageBounds({ srcLong: 4000, inches: null }, 'ijazah', D)];
    const list = attempts(bounds, D);
    expect(list.slice(0, 4).map((a) => a.q)).toEqual(D.compression.qualities);
    expect(list.slice(0, 4).every((a) => a.k === 1)).toBe(true);
    for (const a of list) expect(longSideAt(bounds[0], a)).toBeGreaterThanOrEqual(bounds[0].floor);
    expect(longSideAt(bounds[0], list[list.length - 1])).toBe(bounds[0].floor);
  });
  it('banyak halaman: terus turun sampai halaman paling longgar pun di lantai', () => {
    const bounds = [pageBounds({ srcLong: 1700, inches: null }, 'ijazah', D), pageBounds({ srcLong: 4000, inches: null }, 'ijazah', D)];
    const last = attempts(bounds, D).at(-1)!;
    expect(longSideAt(bounds[1], last)).toBe(bounds[1].floor);
    expect(longSideAt(bounds[0], last)).toBe(bounds[0].floor);
  });
});

describe('fitUnder', () => {
  // Ukuran palsu ~ piksel × kualitas, supaya perilaku pencarian bisa diuji tanpa canvas.
  const sizeOf = (long: number, q: number) => Math.round(long * long * 0.7 * q * 0.45);
  const encode = async (_: number, long: number, q: number) => ({ jpeg: new Uint8Array(sizeOf(long, q)), w: Math.round(long * 0.7), h: long });
  const build = async (pages: { jpeg: Uint8Array }[]) => new Uint8Array(pages.reduce((a, p) => a + p.jpeg.length, 0) + 2000);

  it('berhenti pada percobaan pertama yang ≤ 2 MB', async () => {
    const r = await fitUnder([{ srcLong: 4000, inches: null }], 'ijazah', D, encode, build);
    expect(r.underLimit).toBe(true);
    expect(r.pdf.length).toBeLessThanOrEqual(D.items.ijazah.maxBytes);
    expect(r.pages[0].dpi).toBeGreaterThanOrEqual(D.minDpi - 0.5);
  });
  it('melaporkan gagal jika di lantai resolusi pun masih terlalu besar', async () => {
    const r = await fitUnder(Array.from({ length: 6 }, () => ({ srcLong: 4000, inches: null })), 'ijazah', D, encode, build);
    expect(r.underLimit).toBe(false);
    expect(r.floorHit).toBe(true);
    const items = docChecks('ijazah', { bytes: r.pdf.length, pages: 6, passthrough: false, inputBytes: 30e6, inputDesc: '6 file (gambar)', fit: r }, D);
    const size = items.find((i) => i.id === 'ukuran')!;
    expect(size.status).toBe('perbaiki');
    expect(size.fix).toContain('Hapus halaman');
  });
});

describe('PDF', () => {
  it('menggabungkan halaman urut dengan ukuran fisik yang benar', async () => {
    const pdf = await buildPdf([
      { jpeg: JPEG, w: 1654, h: 2339, inches: 11.69 },
      { jpeg: JPEG, w: 2339, h: 1654, inches: 11.69 },
      { jpeg: JPEG, w: 1600, h: 1009, inches: 3.37 },
    ]);
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(3);
    const [a, b, c] = doc.getPages().map((p) => p.getSize());
    expect(a.height).toBeCloseTo(11.69 * 72, 0);
    expect(a.width).toBeCloseTo((1654 / 2339) * 11.69 * 72, 0);
    expect(b.width).toBeCloseTo(11.69 * 72, 0);
    expect(c.width).toBeCloseTo(3.37 * 72, 0);
    expect(doc.getAuthor()).toBeUndefined();
  });
});

describe('pemeriksaan dokumen', () => {
  it('PDF asli ≤ batas dipakai apa adanya', () => {
    const items = docChecks('skl', { bytes: 300_000, pages: 1, passthrough: true, inputBytes: 300_000, inputDesc: 'PDF', fit: null }, D);
    expect(items.map((i) => i.status)).toEqual(['lolos', 'lolos']);
    expect(items[0].detail).toContain('apa adanya');
  });
  it('resolusi rendah diperhatikan, bukan diblokir', async () => {
    const r = await fitUnder([{ srcLong: 900, inches: null }], 'ijazah', D,
      async (_, long, q) => ({ jpeg: new Uint8Array(long * q * 100), w: long, h: long }), async (p) => new Uint8Array(p[0].jpeg.length));
    const items = docChecks('ijazah', { bytes: r.pdf.length, pages: 1, passthrough: false, inputBytes: 1e6, inputDesc: '1 file gambar', fit: r }, D);
    const res = items.find((i) => i.id === 'resolusi')!;
    expect(res.status).toBe('perhatikan');
    expect(res.fix).toBeTruthy();
  });
});

describe('nama file', () => {
  it('rapi dan tanpa karakter aneh', () => {
    expect(slugName("Adiba' Nur Ḥasanah")).toBe('adiba_nur_hasanah');
    expect(fileName('ijazah_s1', 'Joni Iskandar', 'pdf')).toBe('ijazah_s1_joni_iskandar.pdf');
    expect(fileName('ktp', '', 'pdf')).toBe('ktp.pdf');
  });
});

describe('rules dokumen', () => {
  it('setiap dokumen punya checklist, nama file, dan target PDF', () => {
    for (const it of Object.values(D.items)) {
      expect(it.checklist.length).toBeGreaterThan(0);
      expect(it.fileName).toMatch(/^[a-z0-9_]+$/);
      expect(it.targetFormat).toBe('pdf');
    }
  });
});
