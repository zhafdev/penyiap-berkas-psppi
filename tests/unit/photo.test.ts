import { describe, expect, it } from 'vitest';
import { erode, floodBg } from '../../src/photo/background';
import { photoChecks } from '../../src/photo/checks';
import { exportJpeg, prepare } from '../../src/photo/pipeline';
import { makeImg } from '../../src/photo/types';
import { rules } from '../../src/rules';
import { fakeCodec, jsCropScale, synthPortrait, type SynthOpts } from '../fixtures/synth';

const R = rules.photo;

async function runCase(o: SynthOpts, tol = R.background.tolerance) {
  const s = synthPortrait(o);
  const original = { ...s.img, data: s.img.data.slice() };
  const p = prepare(s.img, [s.face], s.img.width, s.img.height, tol, R, jsCropScale(original));
  if (!p) throw new Error('prepare null');
  const c = fakeCodec(p.out);
  const e = await exportJpeg(p, R, c.encode, c.decode);
  const items = photoChecks(p.m, e, R);
  const st = (id: string) => items.find((i) => i.id === id)?.status;
  return { s, original, p, e, items, st };
}

describe('mask latar', () => {
  it('tidak menyebar dari tepi bawah (kemeja putih aman)', () => {
    const img = makeImg(20, 20, [0, 0, 0]);
    // kolom putih di tengah bawah, tidak terhubung ke tepi atas/sisi
    for (let y = 10; y < 20; y++) for (let x = 8; x < 12; x++) { const i = (y * 20 + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; }
    const m = floodBg(img, 40, null, 0.75);
    expect(m.reduce((a, b) => a + b, 0)).toBe(0);
  });
  it('erosi mengikis tepi sebesar r', () => {
    const W = 20, H = 20, m = new Uint8Array(W * H);
    for (let y = 2; y < 18; y++) for (let x = 2; x < 18; x++) m[y * W + x] = 1;
    const e = erode(m, W, H, 3);
    expect(e[5 * W + 5]).toBe(1);
    expect(e[4 * W + 4]).toBe(0);
    expect(e.reduce((a, b) => a + b, 0)).toBe(10 * 10);
  });
});

describe('pipeline foto (fixture sintetis)', () => {
  it('latar #FDFDFD menjadi #FFFFFF dan semua butir lolos', async () => {
    const { st, p, e, items } = await runCase({ bg: [253, 253, 253] });
    expect(p.m.bgBefore.whiteFrac).toBe(0);
    expect(e.whiteAfter).toBeGreaterThanOrEqual(R.background.whitePass);
    expect(p.m.ratioAfter).toBeGreaterThanOrEqual(R.face.min);
    expect(p.m.ratioAfter).toBeLessThanOrEqual(R.face.max);
    expect(items.filter((i) => i.status === 'perbaiki')).toEqual([]);
    expect(st('latar')).toBe('lolos');
    expect(st('proporsi')).toBe('lolos');
    expect(st('bahu')).toBe('lolos');
    expect(st('jarak-atas')).toBe('lolos');
    expect(st('format')).toBe('lolos');
  });

  it('hasil 3:4 sesuai rules.json', async () => {
    const { p } = await runCase({});
    expect(p.out.width / p.out.height).toBeCloseTo(R.aspect.w / R.aspect.h, 6);
    expect(p.out.width).toBe(R.output.w);
  });

  it('titik tengah foto jatuh di antara bibir dan dagu', async () => {
    const { p, s } = await runCase({});
    const sx = p.geo.outW / p.geo.crop.w;
    const mouthY = (500 + 74 - p.geo.crop.y) * sx; // bibir di fixture
    const chinY = (s.chin - p.geo.crop.y) * sx;
    expect(p.geo.outH / 2).toBeGreaterThan(mouthY);
    expect(p.geo.outH / 2).toBeLessThan(chinY);
  });

  it('latar abu-abu muda (#E6E6E6) tetap bisa diputihkan', async () => {
    const { st, e } = await runCase({ bg: [230, 230, 230] });
    expect(st('latar')).toBe('lolos');
    expect(e.whiteAfter).toBeGreaterThanOrEqual(R.background.whitePass);
  });

  it('latar biru tidak dipaksa putih: Perbaiki dan bahu tidak dinilai', async () => {
    const { st, items, p } = await runCase({ bg: [60, 120, 200] });
    expect(p.m.bgNearWhite).toBe(false);
    expect(st('latar')).toBe('perbaiki');
    expect(items.find((i) => i.id === 'latar')!.detail).toContain('#3C78C8');
    expect(st('bahu')).toBe('cek');
    expect(st('proporsi')).toBe('cek');
  });

  it('bayangan gelap di belakang kepala terdeteksi sebagai latar tidak putih', async () => {
    const { st, p } = await runCase({ shadow: { gray: 175, dx: 150 } });
    expect(p.m.bgResidualFrac).toBeGreaterThan(R.background.residual.maxFrac);
    expect(st('latar')).toBe('perbaiki');
    // geometri tidak divonis selama latar belum rata
    expect(st('bahu')).toBe('cek');
    expect(st('proporsi')).toBe('cek');
  });

  it('bayangan gelap hilang jika toleransi dinaikkan ke maksimum', async () => {
    const { st } = await runCase({ shadow: { gray: 175, dx: 150 } }, R.background.toleranceMax);
    expect(st('latar')).toBe('lolos');
  });

  it('bayangan tipis ikut diputihkan pada toleransi bawaan', async () => {
    const { st } = await runCase({ shadow: { gray: 236, dx: 150 } });
    expect(st('latar')).toBe('lolos');
  });

  it('terlalu dekat: badan kurang, tidak ditambal', async () => {
    const { st, items } = await runCase({ scale: 2.2, dy: -620 });
    expect(st('bahu')).toBe('perbaiki');
    expect(items.find((i) => i.id === 'bahu')!.title).toBe('Foto terlalu dekat');
  });

  it('bahu terpotong oleh bingkai asli', async () => {
    const { st, items } = await runCase({ bodyFrac: 1.3 });
    expect(st('bahu')).toBe('perbaiki');
    expect(items.find((i) => i.id === 'bahu')!.title).toBe('Bahu terpotong');
  });

  it('foto hitam putih ditandai', async () => {
    const { st } = await runCase({ grayscale: true });
    expect(st('warna')).toBe('perbaiki');
  });

  it('kemeja putih di bawah tidak ikut diputihkan', async () => {
    const { p } = await runCase({});
    const x = Math.round(p.geo.outW / 2 - 25 * (p.geo.outW / p.geo.crop.w)); // di kemeja, di luar dasi
    const y = p.geo.outH - 5;
    const i = (y * p.geo.outW + x) * 4;
    expect(p.out.data[i]).toBe(246);
  });

  it('latar di samping rahang (di dalam kotak wajah) ikut diputihkan', async () => {
    // Regresi: pelindung wajah berbentuk kotak membuat kantong latar di samping dagu tetap abu-abu.
    for (const noLandmarks of [false, true]) {
      const { p } = await runCase({ bg: [236, 236, 236], noLandmarks });
      const sx = p.geo.outW / p.geo.crop.w;
      const x = Math.round((375 - p.geo.crop.x) * sx), y = Math.round((615 - p.geo.crop.y) * sx);
      const i = (y * p.geo.outW + x) * 4;
      expect([p.out.data[i], p.out.data[i + 1], p.out.data[i + 2]], noLandmarks ? 'tanpa landmark' : 'dengan landmark').toEqual([255, 255, 255]);
    }
  });

  it('piksel di luar latar tidak berubah selain penghalusan tepi 1 px', async () => {
    const { p, original } = await runCase({});
    const ref = jsCropScale(original)(p.geo.crop, p.geo.outW, p.geo.outH);
    let changed = 0, changedInFace = 0;
    const f = p.geo.face;
    for (let q = 0; q < p.mask.length; q++) {
      if (p.mask[q]) continue;
      const i = q * 4;
      if (p.out.data[i] !== ref.data[i] || p.out.data[i + 1] !== ref.data[i + 1] || p.out.data[i + 2] !== ref.data[i + 2]) {
        changed++;
        const x = q % p.geo.outW, y = (q / p.geo.outW) | 0;
        // bagian dalam wajah (sudut kotak detektor berisi tepi kulit–latar yang memang dihaluskan)
        if (x > f.x + 0.2 * f.w && x < f.x + 0.8 * f.w && y > f.y && y < f.y + 0.75 * f.h) changedInFace++;
      }
    }
    expect(changed).toBeLessThanOrEqual(p.m.featheredPx);
    expect(changedInFace).toBe(0);
  });
});

describe('ekspor JPG', () => {
  it('menurunkan kualitas bertahap sampai ≤ 2 MB', async () => {
    const { p } = await runCase({});
    const c = fakeCodec(p.out, (q) => Math.round(q * 2_600_000));
    const e = await exportJpeg(p, R, c.encode, c.decode);
    expect(e.bytes).toBeLessThanOrEqual(R.maxBytes);
    expect(e.quality).toBeCloseTo(0.74, 2);
  });
  it('berhenti di qMin dan melaporkan Perbaiki jika tetap terlalu besar', async () => {
    const { p } = await runCase({});
    const c = fakeCodec(p.out, () => 3_000_000);
    const e = await exportJpeg(p, R, c.encode, c.decode);
    expect(e.quality).toBeGreaterThanOrEqual(R.jpeg.qMin);
    const items = photoChecks(p.m, e, R);
    expect(items.find((i) => i.id === 'format')!.status).toBe('perbaiki');
  });
});

describe('DR-07: setiap Perbaiki disertai langkah perbaikan', () => {
  const cases: SynthOpts[] = [{}, { bg: [60, 120, 200] }, { shadow: { gray: 175, dx: 150 } }, { scale: 2.2, dy: -620 }, { bodyFrac: 1.3 }, { grayscale: true }];
  it.each(cases.map((c, i) => [i, c] as const))('kasus %i', async (_, o) => {
    const { items } = await runCase(o);
    for (const it of items.filter((x) => x.status === 'perbaiki')) expect(it.fix, it.id).toBeTruthy();
  });
});
