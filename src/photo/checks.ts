import { item, type CheckItem } from '../core/result';
import type { PhotoRules } from '../rules';
import type { Exported, Measures } from './pipeline';

const pct = (v: number, d = 1) => (v * 100).toFixed(d).replace('.', ',');
const mb = (b: number) => (b / 1024 / 1024).toFixed(2).replace('.', ',');

/** Hasil jika tidak ada wajah yang terdeteksi. */
export function noFaceChecks(): CheckItem[] {
  return [item('wajah', 'perbaiki', 'Wajah tidak terdeteksi',
    'Alat tidak menemukan wajah di foto ini.',
    'Pakai foto menghadap depan dengan cahaya cukup, tanpa masker atau kacamata hitam.')];
}

/** Menerjemahkan hasil ukur menjadi butir pemeriksaan berbahasa verifikator. Urutan = urutan tampil. */
export function photoChecks(m: Measures, e: Exported, R: PhotoRules): CheckItem[] {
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

  // Kualitas
  if (m.colorfulness < R.quality.colorfulnessMin) out.push(item('warna', 'perbaiki', 'Foto hitam putih',
    'Ketentuan meminta foto berwarna.', 'Pakai file foto berwarna yang asli.'));
  if (Math.max(m.origW, m.origH) < R.minLongSidePx) out.push(item('repro', 'perhatikan', 'Resolusi foto asli rendah',
    `Sisi terpanjang ${Math.max(m.origW, m.origH)} px.`, 'Pakai file asli dari kamera atau studio, bukan tangkapan layar atau foto ulang dari HP.'));
  if (m.sharpness < R.quality.sharpnessMin) out.push(item('tajam', 'perhatikan', 'Foto tidak tajam',
    'Wajah tampak kurang tajam.', 'Pastikan foto tidak kabur dan bukan hasil scan atau foto ulang dari layar.'));

  return out;
}
