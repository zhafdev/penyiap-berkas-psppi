import { describe, expect, it } from 'vitest';
import { photoChecks, type AttireProfile } from '../../src/photo/checks';
import { chroma, colorName, rgbToLab } from '../../src/photo/color';
import { pose } from '../../src/photo/landmarks';
import { exportJpeg, prepare } from '../../src/photo/pipeline';
import { rules } from '../../src/rules';
import { fakeCodec, jsCropScale, synthLandmarks, synthPortrait, type SynthOpts } from '../fixtures/synth';

const R = rules.photo;

async function run(o: SynthOpts, profile: AttireProfile = 'pria') {
  const s = synthPortrait(o);
  const original = { ...s.img, data: s.img.data.slice() };
  const p = prepare(s.img, [s.face], s.img.width, s.img.height, R.background.tolerance, R, jsCropScale(original))!;
  const c = fakeCodec(p.out);
  const e = await exportJpeg(p, R, c.encode, c.decode);
  const items = photoChecks(p.m, e, R, profile);
  const get = (id: string) => items.find((i) => i.id === id);
  return { p, items, get, st: (id: string) => get(id)?.status };
}

describe('warna (color picker)', () => {
  it('#FFFFFF dan #000000', () => {
    const w = rgbToLab(255, 255, 255), k = rgbToLab(0, 0, 0);
    expect(w[0]).toBeCloseTo(100, 1);
    expect(chroma(w)).toBeLessThan(0.5);
    expect(k[0]).toBeCloseTo(0, 1);
  });
  it('nama warna kasar', () => {
    expect(colorName(rgbToLab(20, 20, 24))).toBe('hitam');
    expect(colorName(rgbToLab(128, 128, 128))).toBe('abu-abu');
    expect(colorName(rgbToLab(200, 30, 40))).toBe('merah');
    expect(colorName(rgbToLab(230, 200, 30))).toBe('kuning');
    expect(colorName(rgbToLab(30, 140, 60))).toBe('hijau');
    expect(colorName(rgbToLab(60, 100, 200))).toBe('biru');
    expect(colorName(rgbToLab(40, 60, 160))).toBe('biru tua');
  });
});

describe('pose dari landmark', () => {
  it('wajah lurus', () => {
    const p = pose(synthLandmarks(450, 500, 110, 140, 1, {}));
    expect(Math.abs(p.rollDeg)).toBeLessThan(0.5);
    expect(Math.abs(p.yawRatio)).toBeLessThan(0.02);
  });
  it('kepala miring 10° terbaca sebagai roll, bukan yaw', () => {
    const p = pose(synthLandmarks(450, 500, 110, 140, 1, { rollDeg: 10 }));
    expect(p.rollDeg).toBeCloseTo(10, 0);
    expect(Math.abs(p.yawRatio)).toBeLessThan(0.02);
  });
});

describe('pemeriksaan pakaian', () => {
  it('pria: kemeja putih, jas hitam, dasi hitam → lolos', async () => {
    const { st, get } = await run({});
    expect(st('kemeja')).toBe('lolos');
    expect(st('jas')).toBe('lolos');
    expect(st('dasi')).toBe('lolos');
    expect(get('dasi')!.swatches![0].hex).toBe('#141418');
  });
  it('jas abu-abu', async () => {
    const { st, get } = await run({ jacket: [128, 128, 132] });
    expect(st('jas')).toBe('perhatikan');
    expect(get('jas')!.title).toContain('abu-abu');
  });
  it('dasi merah, kuning, hijau', async () => {
    for (const [tie, name] of [[[190, 30, 40], 'merah'], [[230, 200, 30], 'kuning'], [[30, 140, 60], 'hijau']] as const) {
      const { st, get } = await run({ tie: [...tie] });
      expect(st('dasi')).toBe('perhatikan');
      expect(get('dasi')!.title).toContain(name);
    }
  });
  it('kemeja berwarna (biru muda)', async () => {
    const { st, get } = await run({ shirt: [150, 190, 235] });
    expect(st('kemeja')).toBe('perhatikan');
    expect(get('kemeja')!.title).toContain('biru');
  });
  it('jas bergaris terindikasi bermotif', async () => {
    const { st } = await run({ jacketStripes: 60 });
    expect(st('jas-motif')).toBe('perhatikan');
  });
  it('wanita tanpa dasi: kemeja dinilai di tengah, dasi tidak dinilai', async () => {
    const { st } = await run({ tie: null }, 'wanita');
    expect(st('kemeja')).toBe('lolos');
    expect(st('dasi')).toBeUndefined();
    expect(st('jas')).toBe('lolos');
  });
  it('jilbab hitam lolos, jilbab cokelat diperhatikan', async () => {
    const base = { H: 1400, dy: 60, tie: null, hijab: [22, 22, 26] as [number, number, number] };
    expect((await run(base, 'jilbab')).st('jilbab')).toBe('lolos');
    const brown = await run({ ...base, hijab: [120, 80, 50] }, 'jilbab');
    expect(brown.st('jilbab')).toBe('perhatikan');
    expect(brown.get('jilbab')!.title).toContain('cokelat');
  });
  it('tanpa jenis pakaian: diminta memilih', async () => {
    const { st } = await run({}, null);
    expect(st('pakaian-jenis')).toBe('cek');
    expect(st('kemeja')).toBe('lolos');
  });
  it('pakaian tidak pernah memblokir (tidak ada Perbaiki)', async () => {
    const { items } = await run({ jacket: [128, 128, 132], tie: [190, 30, 40], shirt: [150, 190, 235] });
    expect(items.filter((i) => i.group === 'Pakaian' && i.status === 'perbaiki')).toEqual([]);
  });
});

describe('pemeriksaan wajah dan pose', () => {
  it('normal: semua lolos', async () => {
    const { st } = await run({});
    for (const id of ['gigi', 'pose', 'hadap', 'kacamata', 'masker']) expect(st(id), id).toBe('lolos');
  });
  it('gigi terlihat', async () => {
    expect((await run({ mouthOpen: 16, teeth: true })).st('gigi')).toBe('perhatikan');
  });
  it('mulut sedikit terbuka tanpa gigi tetap lolos', async () => {
    expect((await run({ mouthOpen: 16, teeth: false })).st('gigi')).toBe('lolos');
  });
  it('kepala miring', async () => {
    expect((await run({ rollDeg: 9 })).st('pose')).toBe('perhatikan');
  });
  it('menoleh', async () => {
    expect((await run({ yaw: 0.25 })).st('hadap')).toBe('perhatikan');
  });
  it('kacamata gelap', async () => {
    expect((await run({ sunglasses: true })).st('kacamata')).toBe('perhatikan');
  });
  it('masker biru muda', async () => {
    expect((await run({ mask: [170, 200, 230] })).st('masker')).toBe('perhatikan');
  });
  it('tanpa landmark: pakaian dan pose menjadi Cek sendiri', async () => {
    const { st, items } = await run({ noLandmarks: true });
    expect(st('landmark')).toBe('cek');
    expect(items.some((i) => i.group === 'Pakaian')).toBe(false);
  });
});

describe('kualitas foto', () => {
  it('foto normal berwarna dan tanpa indikasi repro', async () => {
    const { st } = await run({});
    expect(st('warna')).toBe('lolos');
    expect(st('moire')).toBeUndefined();
    expect(st('layar')).toBeUndefined();
  });
  it('pola moiré terdeteksi', async () => {
    const { st, p } = await run({ moire: true });
    expect(p.m.moire).toBeGreaterThan(R.quality.moireMax);
    expect(st('moire')).toBe('perhatikan');
  });
  it('bingkai gelap (foto layar/scan) terdeteksi', async () => {
    expect((await run({ darkFrame: true })).st('layar')).toBe('perhatikan');
  });
  it('jas hitam menyentuh tepi bawah tidak dianggap bingkai', async () => {
    expect((await run({ bodyFrac: 1.3 })).st('layar')).toBeUndefined();
  });
});

describe('titik tengah dari landmark', () => {
  it('memakai tengah bibir bawah–dagu', async () => {
    const { p } = await run({});
    expect(p.m.anchorFromLandmarks).toBe(true);
    const lm = p.geo.landmarks;
    const mid = (lm[57].y + lm[8].y) / 2;
    expect(Math.abs(mid - p.geo.outH / 2)).toBeLessThan(2);
  });
});

describe('DR-07 tahap 2: setiap butir bukan Lolos punya langkah perbaikan', () => {
  const cases: SynthOpts[] = [{ jacket: [128, 128, 132] }, { tie: [190, 30, 40] }, { shirt: [150, 190, 235] }, { mouthOpen: 16, teeth: true }, { rollDeg: 9 }, { yaw: 0.25 }, { sunglasses: true }, { mask: [170, 200, 230] }, { moire: true }, { darkFrame: true }, { jacketStripes: 60 }];
  it.each(cases.map((c, i) => [i, c] as const))('kasus %i', async (_, o) => {
    const { items } = await run(o);
    for (const it of items.filter((x) => x.status === 'perbaiki' || x.status === 'perhatikan')) expect(it.fix, it.id).toBeTruthy();
  });
});
