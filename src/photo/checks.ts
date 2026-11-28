import { item, type CheckItem } from '../core/result';
import type { PhotoRules } from '../rules';
import type { Patch } from './attire';
import { chroma, colorName } from './color';
import type { Exported, Measures } from './pipeline';

/** Jenis pakaian yang dipilih pengguna; menentukan apakah dasi atau jilbab dinilai. */
export type AttireProfile = 'pria' | 'wanita' | 'jilbab' | null;

export const GROUPS = ['Latar dan potongan', 'Pakaian', 'Wajah dan pose', 'Kualitas foto'] as const;
const GROUP_OF: Record<string, (typeof GROUPS)[number]> = {
  wajah: 'Latar dan potongan', latar: 'Latar dan potongan', proporsi: 'Latar dan potongan', bahu: 'Latar dan potongan',
  atas: 'Latar dan potongan', 'jarak-atas': 'Latar dan potongan', format: 'Latar dan potongan',
  'pakaian-jenis': 'Pakaian', kemeja: 'Pakaian', jas: 'Pakaian', 'jas-motif': 'Pakaian', dasi: 'Pakaian', jilbab: 'Pakaian',
  landmark: 'Wajah dan pose', gigi: 'Wajah dan pose', pose: 'Wajah dan pose', hadap: 'Wajah dan pose', kacamata: 'Wajah dan pose', masker: 'Wajah dan pose',
  warna: 'Kualitas foto', tajam: 'Kualitas foto', repro: 'Kualitas foto', moire: 'Kualitas foto', layar: 'Kualitas foto',
};

const pct = (v: number, d = 1) => (v * 100).toFixed(d).replace('.', ',');
const mb = (b: number) => (b / 1024 / 1024).toFixed(2).replace('.', ',');

/** Hasil jika tidak ada wajah yang terdeteksi. */
export function noFaceChecks(): CheckItem[] {
  return [item('wajah', 'perbaiki', 'Wajah tidak terdeteksi',
    'Alat tidak menemukan wajah di foto ini.',
    'Pakai foto menghadap depan dengan cahaya cukup, tanpa masker atau kacamata hitam.')];
}

/** Menerjemahkan hasil ukur menjadi butir pemeriksaan berbahasa verifikator. Urutan = urutan tampil. */
export function photoChecks(m: Measures, e: Pick<Exported, 'bytes' | 'quality' | 'whiteAfter'>, R: PhotoRules, profile: AttireProfile = null): CheckItem[] {
  const out: CheckItem[] = [];
  const F = R.face;

  if (m.faceCount > 1) out.push(item('wajah', 'perhatikan', 'Terdeteksi lebih dari satu wajah',
    'Alat memakai wajah terbesar.', 'Pastikan hanya kamu yang ada di foto.'));

  // Latar
  if (!m.bgNearWhite) {
    out.push(item('latar', 'perbaiki', 'Latar tidak putih, pastikan kode #ffffff',
      `Warna latar di sudut foto ${m.cornerHex}. Alat hanya memutihkan latar yang sudah hampir putih.`,
      'Foto ulang dengan latar putih, atau ganti latar dengan aplikasi penyunting lalu masukkan lagi.'));
  } else if (m.bgResidualFrac > R.background.residual.maxFrac) {
    out.push(item('latar', 'perbaiki', 'Latar tidak putih, pastikan kode #ffffff',
      `Masih ada bayangan atau area abu-abu di latar (${pct(m.bgResidualFrac)}% dari luas latar) yang tidak ikut diputihkan.`,
      'Naikkan toleransi latar di pengaturan lanjutan lalu proses ulang. Jika masih ada, foto ulang dengan cahaya latar rata tanpa bayangan di belakang kepala.'));
  } else if (e.whiteAfter >= R.background.whitePass) {
    out.push(item('latar', 'lolos', `Latar sekarang #FFFFFF (${pct(e.whiteAfter)}% piksel latar)`,
      `Sebelumnya ${pct(m.bgBefore.whiteFrac)}% yang #FFFFFF; warna latar dominan ${m.bgBefore.mode}.`));
  } else {
    out.push(item('latar', 'perbaiki', 'Latar tidak putih, pastikan kode #ffffff',
      `Baru ${pct(e.whiteAfter)}% piksel latar yang #FFFFFF (target ${pct(R.background.whitePass, 0)}%).`,
      'Naikkan toleransi latar di pengaturan lanjutan, atau foto ulang dengan cahaya latar rata tanpa bayangan di belakang kepala.'));
  }

  // Geometri (puncak kepala, bahu, jarak atas) diukur dari mask latar, jadi hanya bisa dipercaya
  // jika latar hampir putih dan rata. Jika tidak, butir itu menjadi "Cek sendiri", bukan vonis.
  const reliable = m.bgNearWhite && m.bgResidualFrac <= R.background.residual.maxFrac && !m.headTopEstimated;
  const why = !m.bgNearWhite ? 'latar belum putih' : 'ada bayangan atau area abu-abu di latar';

  // Proporsi wajah
  const okRatio = m.ratioAfter >= F.min - F.slack && m.ratioAfter <= F.max + F.slack;
  if (!reliable) out.push(item('proporsi', 'cek', 'Proporsi wajah belum bisa dipastikan',
    `Puncak kepala tidak bisa diukur karena ${why}. Perkiraan ${pct(m.ratioAfter)}%, target ${pct(F.min, 0)}–${pct(F.max, 0)}%. Perbaiki latar dulu.`));
  else if (okRatio) out.push(item('proporsi', 'lolos', `Proporsi wajah ${pct(m.ratioAfter)}% dari tinggi foto`,
    `Puncak kepala sampai dagu. Sebelumnya ${pct(m.ratioBefore)}%, target ${pct(F.min, 0)}–${pct(F.max, 0)}%. Titik tengah foto di antara bibir dan dagu.`));
  else out.push(item('proporsi', 'perbaiki', m.ratioAfter > F.max ? 'Foto terlalu dekat' : 'Wajah terlalu kecil',
    `Proporsi wajah ${pct(m.ratioAfter)}%, target ${pct(F.min, 0)}–${pct(F.max, 0)}%.`,
    'Foto ulang dengan kepala dan bahu terlihat utuh, lalu masukkan lagi.'));

  // Bahu dan jarak atas
  if (!reliable) {
    out.push(item('bahu', 'cek', 'Bahu dan jarak kepala belum bisa dinilai', `Penilaian ini perlu latar putih yang rata; saat ini ${why}.`));
  } else if (m.padBottom > R.tooCloseTolerance) {
    out.push(item('bahu', 'perbaiki', 'Foto terlalu dekat',
      'Saat dipotong ke proporsi yang benar, bagian badan di bawah tidak cukup. Alat tidak menambal bagian badan.',
      'Foto ulang dari jarak lebih jauh sampai bahu dan sebagian dada terlihat.'));
  } else if (!m.shouldersInside) {
    out.push(item('bahu', 'perbaiki', 'Bahu terpotong',
      'Batas bahu kiri dan kanan harus terlihat.',
      'Foto ulang dari jarak sedikit lebih jauh, dengan badan di tengah bingkai.'));
  } else {
    out.push(item('bahu', 'lolos', 'Bahu kiri dan kanan utuh di dalam bingkai'));
  }

  if (reliable) {
    if (m.padTop > 0) out.push(item('atas', 'perhatikan', 'Bagian atas foto asli sempit',
      'Alat menambahkan latar putih di atas kepala.', 'Periksa apakah rambut bagian atas tidak terpotong.'));
    if (m.topMargin >= R.topMarginMin) out.push(item('jarak-atas', 'lolos', `Ada jarak kepala ke batas atas (${pct(m.topMargin, 0)}% tinggi foto)`));
    else out.push(item('jarak-atas', 'perbaiki', 'Kepala terlalu dekat dengan batas atas',
      `Jarak ${pct(m.topMargin, 0)}%, minimal ${pct(R.topMarginMin, 0)}%.`, 'Foto ulang dengan ruang kosong di atas kepala.'));
  }

  // Format
  const sizeOk = e.bytes <= R.maxBytes;
  out.push(item('format', sizeOk ? 'lolos' : 'perbaiki', `JPG ${mb(e.bytes)} MB, rasio ${R.aspect.w}:${R.aspect.h}`,
    `Batas ${mb(R.maxBytes)} MB. Kualitas JPEG ${e.quality.toFixed(2)}.`,
    sizeOk ? undefined : 'Pakai foto dengan resolusi lebih kecil, lalu proses ulang.'));

  out.push(...attireChecks(m, R, profile), ...faceChecks(m, R), ...qualityChecks(m, R));
  for (const i of out) i.group = GROUP_OF[i.id] ?? 'Latar dan potongan';
  return out;
}

// ---------- Pakaian (indikasi, tidak memblokir) ----------

const sw = (label: string, p?: Patch) => (p ? [{ label, hex: p.hex }] : []);
const usable = (p: Patch | undefined, R: PhotoRules): p is Patch => !!p && p.valid >= R.attire.patchMinValid;
const desc = (p: Patch) => `${p.hex} (L* ${p.lab[0].toFixed(0)}, kroma ${chroma(p.lab).toFixed(0)})`;

type Verdict = { ok: boolean; kind: 'ok' | 'abu' | 'warna' | 'gelap'; name: string };

function isWhite(p: Patch, R: PhotoRules): Verdict {
  const W = R.attire.white, C = chroma(p.lab), L = p.lab[0];
  if (L >= W.minL && C <= W.maxC) return { ok: true, kind: 'ok', name: 'putih' };
  if (C > W.maxC) return { ok: false, kind: 'warna', name: colorName(p.lab) };
  return { ok: false, kind: L >= W.warnMinL ? 'abu' : 'gelap', name: colorName(p.lab) };
}

function isBlack(p: Patch, R: PhotoRules): Verdict {
  const B = R.attire.black, C = chroma(p.lab), L = p.lab[0];
  if (L <= B.maxL && C <= B.maxC) return { ok: true, kind: 'ok', name: 'hitam' };
  if (C > B.maxC * 1.5) return { ok: false, kind: 'warna', name: colorName(p.lab) };
  return { ok: false, kind: 'abu', name: L <= B.grayMaxL ? 'abu-abu tua' : 'abu-abu' };
}

export function attireChecks(m: Measures, R: PhotoRules, profile: AttireProfile): CheckItem[] {
  const out: CheckItem[] = [];
  const a = m.attire;
  if (!a) return out;
  const unseen = (id: string, what: string) => item(id, 'cek', `${what} belum bisa dinilai`, 'Area sampel berada di luar foto atau tertutup latar.');

  if (!profile) out.push(item('pakaian-jenis', 'cek', 'Pilih jenis pakaian', 'Pilih pria, wanita, atau wanita berjilbab supaya dasi atau jilbab ikut dinilai.'));

  // Kemeja
  const shirtKeys = profile === 'pria' ? ['shirtSidesL', 'shirtSidesR'] : profile ? ['shirtCenter'] : ['shirtCenter', 'shirtSidesL', 'shirtSidesR'];
  const shirts = shirtKeys.map((k) => a[k]).filter((p): p is Patch => usable(p, R));
  if (!shirts.length) out.push(unseen('kemeja', 'Warna kemeja'));
  else {
    const verdicts = shirts.map((p) => ({ p, v: isWhite(p, R) }));
    // Tanpa jenis pakaian, satu sampel putih sudah cukup (posisi dasi/kerah belum diketahui).
    const bad = profile ? verdicts.find((x) => !x.v.ok) : verdicts.every((x) => !x.v.ok) ? verdicts[0] : undefined;
    const swatches = shirts.flatMap((p, i) => sw(`kemeja ${i + 1}`, p));
    if (!bad) out.push(item('kemeja', 'lolos', 'Kemeja tampak putih', `Sampel ${shirts.map(desc).join(', ')}.`, undefined, { swatches }));
    else out.push(item('kemeja', 'perhatikan', bad.v.kind === 'warna' ? `Kemeja tidak putih (tampak ${bad.v.name})` : 'Kemeja tampak kurang putih',
      `Sampel ${desc(bad.p)}. ${bad.v.kind === 'warna' ? 'Ketentuan meminta kemeja putih.' : 'Bisa karena kemeja berwarna terang atau cahaya kurang.'}`,
      'Cek warna kemeja dengan color picker. Jika memang tidak putih, foto ulang dengan kemeja putih polos.', { swatches }));
  }

  // Jas / blazer (dan jas pada jilbab)
  const jackets = ['jacketL', 'jacketR'].map((k) => a[k]).filter((p): p is Patch => usable(p, R));
  const jasLabel = profile === 'wanita' ? 'Blazer' : 'Jas';
  if (!jackets.length) out.push(item('jas', 'perhatikan', `${jasLabel} tidak terlihat`, 'Area jas di kiri-kanan badan tidak ada di foto atau tertutup latar.',
    'Pastikan memakai jas/blazer hitam dan bahu terlihat utuh.'));
  else {
    const bad = jackets.map((p) => ({ p, v: isBlack(p, R) })).find((x) => !x.v.ok);
    const swatches = jackets.flatMap((p, i) => sw(`${jasLabel.toLowerCase()} ${i ? 'kanan' : 'kiri'}`, p));
    if (!bad) out.push(item('jas', 'lolos', `${jasLabel} tampak hitam`, `Sampel ${jackets.map(desc).join(', ')}.`, undefined, { swatches }));
    else out.push(item('jas', 'perhatikan', bad.v.kind === 'abu' ? `${jasLabel} tampak ${bad.v.name}, bukan hitam` : `${jasLabel} tidak hitam (tampak ${bad.v.name})`,
      `Sampel ${desc(bad.p)}. Ketentuan meminta ${jasLabel.toLowerCase()} hitam polos, bukan abu-abu atau jas almamater.`,
      `Cek warna ${jasLabel.toLowerCase()} dengan color picker. Jika abu-abu atau berwarna, foto ulang dengan ${jasLabel.toLowerCase()} hitam polos.`, { swatches }));
    const patterned = jackets.find((p) => p.stdL > R.attire.black.patternMaxStdL);
    if (patterned) out.push(item('jas-motif', 'perhatikan', `${jasLabel} kemungkinan bermotif`,
      `Kecerahan di area ${jasLabel.toLowerCase()} tidak rata (simpangan L* ${patterned.stdL.toFixed(0)}).`,
      `Pastikan ${jasLabel.toLowerCase()} polos tanpa garis, motif, atau logo.`));
  }

  // Dasi (pria)
  if (profile === 'pria') {
    const t = a.tie;
    if (!usable(t, R)) out.push(unseen('dasi', 'Warna dasi'));
    else {
      const v = isBlack(t, R);
      if (v.ok) out.push(item('dasi', 'lolos', 'Dasi tampak hitam', `Sampel ${desc(t)}.`, undefined, { swatches: sw('dasi', t) }));
      else out.push(item('dasi', 'perhatikan', `Dasi tidak hitam (tampak ${v.name})`, `Sampel ${desc(t)}. Ketentuan meminta dasi hitam polos.`,
        'Cek warna dasi dengan color picker. Jika merah, kuning, hijau, atau bermotif, foto ulang dengan dasi hitam polos.', { swatches: sw('dasi', t) }));
    }
  }

  // Jilbab
  if (profile === 'jilbab') {
    const hs = ['hijabSidesL', 'hijabSidesR', 'hijabChin'].map((k) => a[k]).filter((p): p is Patch => usable(p, R));
    if (!hs.length) out.push(unseen('jilbab', 'Warna jilbab'));
    else {
      const bads = hs.map((p) => ({ p, v: isBlack(p, R) })).filter((x) => !x.v.ok);
      const swatches = hs.flatMap((p, i) => sw(`jilbab ${i + 1}`, p));
      if (bads.length * 2 < hs.length) out.push(item('jilbab', 'lolos', 'Jilbab tampak hitam', `Sampel ${hs.map(desc).join(', ')}.`, undefined, { swatches }));
      else out.push(item('jilbab', 'perhatikan', `Jilbab tidak hitam (tampak ${bads[0].v.name})`, `Sampel ${desc(bads[0].p)}. Ketentuan meminta jilbab hitam.`,
        'Cek warna jilbab dengan color picker. Jika tidak hitam, foto ulang dengan jilbab hitam.', { swatches }));
    }
  }
  return out;
}

// ---------- Wajah dan pose (indikasi, tidak memblokir) ----------

export function faceChecks(m: Measures, R: PhotoRules): CheckItem[] {
  const f = m.face, F = R.faceChecks;
  if (!f) return [item('landmark', 'cek', 'Pakaian, gigi, dan pose belum bisa dinilai otomatis', 'Titik-titik wajah tidak terdeteksi.')];
  const out: CheckItem[] = [];

  const teeth = f.mouthOpen >= F.mouthOpenMin && f.teethFrac > F.teeth.maxFrac;
  out.push(teeth
    ? item('gigi', 'perhatikan', 'Gigi terlihat', `Mulut terbuka ${pct(f.mouthOpen)}% tinggi wajah dan area terang di antara bibir ${pct(f.teethFrac, 0)}%.`,
      'Foto ulang tanpa senyum lebar; bibir tertutup atau hanya sedikit terbuka.')
    : item('gigi', 'lolos', 'Gigi tidak terlihat'));

  const roll = Math.abs(f.rollDeg);
  out.push(roll > F.rollMaxDeg
    ? item('pose', 'perhatikan', 'Kepala miring', `Garis mata miring ${roll.toFixed(1).replace('.', ',')}° (batas ${F.rollMaxDeg}°).`,
      'Foto ulang dengan kepala tegak; jangan memutar foto karena badan ikut miring.')
    : item('pose', 'lolos', 'Kepala tegak', `Kemiringan garis mata ${roll.toFixed(1).replace('.', ',')}°.`));

  const turned = Math.abs(f.yawRatio) > F.yawMaxRatio || Math.abs(f.jawAsym) > F.jawAsymMax;
  out.push(turned
    ? item('hadap', 'perhatikan', 'Wajah tidak menghadap depan', `Hidung bergeser ${pct(Math.abs(f.yawRatio), 0)}% jarak antarmata dari tengah.`,
      'Foto ulang dengan wajah dan badan lurus menghadap kamera.')
    : item('hadap', 'lolos', 'Wajah menghadap depan'));

  out.push(f.eyeDarkRatio < F.darkGlassesRatio
    ? item('kacamata', 'perhatikan', 'Kemungkinan memakai kacamata gelap', `Area mata jauh lebih gelap dari pipi (rasio ${f.eyeDarkRatio.toFixed(2)}).`,
      'Lepas kacamata hitam lalu foto ulang. Abaikan jika ini hanya bayangan.')
    : item('kacamata', 'lolos', 'Tidak tampak kacamata gelap'));

  const lighter = f.lowerLab[0] - f.cheekLab[0] > F.mask.lighterBy;
  const bluer = f.cheekLab[2] - f.lowerLab[2] > F.mask.bluerBy;
  out.push(lighter || bluer
    ? item('masker', 'perhatikan', 'Kemungkinan memakai masker', 'Warna bagian bawah wajah berbeda jauh dari pipi.',
      'Lepas masker atau penutup wajah lalu foto ulang.')
    : item('masker', 'lolos', 'Tidak tampak masker'));
  return out;
}

// ---------- Kualitas ----------

export function qualityChecks(m: Measures, R: PhotoRules): CheckItem[] {
  const Q = R.quality, out: CheckItem[] = [];
  if (m.saturation < Q.saturationFail) out.push(item('warna', 'perbaiki', 'Foto hitam putih',
    `Saturasi wajah ${pct(m.saturation, 0)}%. Ketentuan meminta foto berwarna.`, 'Pakai file foto berwarna yang asli.'));
  else if (m.saturation < Q.saturationWarn) out.push(item('warna', 'perhatikan', 'Warna foto pucat',
    `Saturasi wajah ${pct(m.saturation, 0)}%.`, 'Pastikan foto berwarna, bukan hitam putih atau hasil fotokopi.'));
  else out.push(item('warna', 'lolos', 'Foto berwarna'));

  out.push(m.sharpness < Q.sharpnessMin
    ? item('tajam', 'perhatikan', 'Foto tidak tajam', 'Wajah tampak kurang tajam.', 'Pastikan foto tidak kabur dan bukan hasil scan atau foto ulang dari layar.')
    : item('tajam', 'lolos', 'Foto tajam'));

  if (Math.max(m.origW, m.origH) < R.minLongSidePx) out.push(item('repro', 'perhatikan', 'Resolusi foto asli rendah',
    `Sisi terpanjang ${Math.max(m.origW, m.origH)} px.`, 'Pakai file asli dari kamera atau studio, bukan tangkapan layar atau foto ulang dari HP.'));
  if (m.moire > Q.moireMax) out.push(item('moire', 'perhatikan', 'Kemungkinan foto ulang dari layar atau cetakan',
    'Ada pola garis berulang (moiré) di area wajah.', 'Pakai file foto asli, bukan foto dari layar HP/komputer atau dari cetakan.'));
  if (m.darkBorders >= 2) out.push(item('layar', 'perhatikan', 'Kemungkinan hasil scan atau foto layar',
    'Ada bingkai gelap di tepi atas dan samping foto.', 'Pakai file foto asli; jika ini hasil potong yang kurang rapi, potong ulang tanpa bingkai.'));
  return out;
}
