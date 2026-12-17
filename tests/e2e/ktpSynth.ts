import type { Page } from '@playwright/test';

/** Data KTP sintetis. Semua fiktif; tidak berasal dari KTP orang sungguhan. */
export const KTP_SINTETIS = {
  provinsi: 'PROVINSI JAWA BARAT',
  kabupaten: 'KABUPATEN SUMEDANG',
  // Memuat digit 5 dan 6; digit 7–12 = 560995 → 16-09-1995, perempuan (+40).
  nik: '3211065609950006',
  nama: 'RINA MARLINA PUTRI',
  ttl: 'SUMEDANG, 16-09-1995',
  alamat: 'KP.CIBODAS HILIR',
  rtrw: '001/009',
  kelDesa: 'SUKAJADI',
  kecamatan: 'TANJUNGSARI',
  /** Isian alamat yang diharapkan dari kartu di atas. */
  alamatDiharapkan: 'Kp. Cibodas Hilir, RT 001/RW 009, Sukajadi, Tanjungsari',
};

/**
 * KTP sintetis yang menyerupai foto e-KTP dari HP: latar bergradasi dengan motif garis
 * (guilloche), pas foto berlatar merah di kanan dengan tulisan di bawahnya, kartu agak miring
 * di atas meja, sedikit buram, lalu disimpan JPEG. Font Open Sans dipakai karena ikut dimuat
 * aplikasi, sehingga hasil render sama di Windows dan CI.
 */
export interface SynthKtpOpts {
  /** Skala kartu di dalam foto (1 = 1600 px lebar). */
  scale?: number;
  /** Buram (px) dan kualitas JPEG. */
  blur?: number;
  quality?: number;
  /** Ketebalan dan kepekatan motif latar. */
  motif?: number;
}
/** Tingkat kesulitan yang dipakai untuk mengukur sebelum/sesudah revisi OCR KTP. */
export const BERSIH: SynthKtpOpts = { scale: 1, blur: 0.8, quality: 0.82, motif: 1 };
export const SEDANG: SynthKtpOpts = { scale: 0.62, blur: 1.1, quality: 0.7, motif: 2.2 };
export const SULIT: SynthKtpOpts = { scale: 0.66, blur: 1.3, quality: 0.5, motif: 3 };

/**
 * Menggambar KTP sintetis di peramban dan mengembalikan JPEG-nya. Fungsi ini mandiri (tanpa
 * rujukan ke luar) supaya bisa dikirim ke halaman sebagai teks dan dipanggil di server dev.
 */
export async function drawSyntheticKtp(d: typeof KTP_SINTETIS, opts: SynthKtpOpts): Promise<Blob> {
    const { scale = 1, blur = 0.8, quality = 0.82, motif = 1 } = opts;
    await document.fonts.load('600 30px "Open Sans"');
    await document.fonts.load('700 40px "Open Sans"');
    const W = 1600, H = 1010;
    const card = document.createElement('canvas'); card.width = W; card.height = H;
    const x = card.getContext('2d')!;
    // Latar bergradasi dan motif garis halus di seluruh kartu.
    const g = x.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#d9ecf6'); g.addColorStop(0.5, '#c9e4ea'); g.addColorStop(1, '#d3e8d8');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.lineWidth = 1.6 * motif;
    for (let k = 0; k < 70; k++) {
      x.strokeStyle = k % 3 ? `rgba(70,130,175,${0.28 * motif})` : `rgba(60,150,120,${0.25 * motif})`;
      x.beginPath();
      for (let px = 0; px <= W; px += 6) {
        const py = k * 15 + 14 * Math.sin(px / 47 + k * 0.7) + 6 * Math.sin(px / 13 + k);
        if (px) x.lineTo(px, py); else x.moveTo(px, py);
      }
      x.stroke();
    }
    // Roset samar di tengah kartu.
    x.strokeStyle = 'rgba(90,120,170,0.22)';
    for (let r = 40; r < 260; r += 9) { x.beginPath(); x.ellipse(800, 520, r, r * 0.8, r / 50, 0, Math.PI * 2); x.stroke(); }

    x.fillStyle = '#181818';
    x.textAlign = 'center';
    x.font = '700 40px "Open Sans"';
    x.fillText(d.provinsi, W / 2, 72); x.fillText(d.kabupaten, W / 2, 124);
    x.textAlign = 'left';
    const L = 50, LI = 90, C = 440, V = 465;
    x.font = '700 40px "Open Sans"';
    x.fillText('NIK', L, 205); x.fillText(':', C, 205); x.fillText(d.nik, V, 205);
    x.font = '600 30px "Open Sans"';
    const rows: [string, string, number][] = [
      ['Nama', d.nama, L], ['Tempat/Tgl Lahir', d.ttl, L], ['Jenis Kelamin', 'PEREMPUAN', L],
      ['Alamat', d.alamat, L], ['RT/RW', d.rtrw, LI], ['Kel/Desa', d.kelDesa, LI], ['Kecamatan', d.kecamatan, LI],
      ['Agama', 'ISLAM', L], ['Status Perkawinan', 'BELUM KAWIN', L], ['Pekerjaan', 'KARYAWAN SWASTA', L],
      ['Kewarganegaraan', 'WNI', L], ['Berlaku Hingga', 'SEUMUR HIDUP', L],
    ];
    rows.forEach(([label, value, lx], i) => {
      const y = 272 + i * 52;
      x.fillText(label, lx, y); x.fillText(':', C, y); x.fillText(value, V, y);
    });
    x.fillText('Gol. Darah : O', 840, 272 + 2 * 52);

    // Pas foto berlatar merah dan tulisan di bawahnya (area yang sering menghasilkan sampah OCR).
    const PX = 1110, PY = 190, PW = 390, PH = 500;
    x.fillStyle = '#c8202a'; x.fillRect(PX, PY, PW, PH);
    x.fillStyle = '#2a211c'; x.beginPath(); x.ellipse(PX + PW / 2, PY + 175, 118, 140, 0, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#c99a7a'; x.beginPath(); x.ellipse(PX + PW / 2, PY + 205, 92, 118, 0, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#e8e8e8';
    x.beginPath(); x.moveTo(PX + 20, PY + PH); x.quadraticCurveTo(PX + PW / 2, PY + 300, PX + PW - 20, PY + PH); x.fill();
    // Tekstur rambut dan kerah: garis kontras tinggi yang mudah terbaca sebagai huruf oleh OCR.
    x.strokeStyle = '#111'; x.lineWidth = 3;
    for (let k = 0; k < 14; k++) { x.beginPath(); x.moveTo(PX + 80 + k * 17, PY + 60); x.lineTo(PX + 70 + k * 19, PY + 150 + (k % 4) * 12); x.stroke(); }
    x.fillStyle = '#1b1b1b'; x.fillRect(PX + PW / 2 - 8, PY + 330, 16, PH - 330);
    x.beginPath(); x.moveTo(PX + PW / 2 - 70, PY + 330); x.lineTo(PX + PW / 2, PY + 400); x.lineTo(PX + PW / 2 + 70, PY + 330); x.lineWidth = 6; x.stroke();
    x.fillStyle = '#181818'; x.font = '600 28px "Open Sans"'; x.textAlign = 'center';
    x.fillText('SUMEDANG', PX + PW / 2, PY + PH + 50);
    x.fillText('12-05-2018', PX + PW / 2, PY + PH + 92);
    x.strokeStyle = '#222'; x.lineWidth = 3; x.beginPath();
    for (let t = 0; t <= 1; t += 0.02) { const sx = PX + 60 + t * 270, sy = PY + PH + 150 + 18 * Math.sin(t * 19); if (t) x.lineTo(sx, sy); else x.moveTo(sx, sy); }
    x.stroke();

    // Difoto di atas meja: agak miring, sedikit buram, JPEG.
    const out = document.createElement('canvas'); out.width = 1900; out.height = 1350;
    const o = out.getContext('2d')!;
    o.fillStyle = '#6d5a48'; o.fillRect(0, 0, out.width, out.height);
    o.save(); o.translate(950, 675); o.rotate(0.006); o.scale(scale, scale); o.filter = `blur(${blur / scale}px)`;
    o.drawImage(card, -W / 2, -H / 2); o.restore();
    return new Promise<Blob>((r) => out.toBlob((b) => r(b!), 'image/jpeg', quality));
}

export async function putSyntheticKtp(page: Page, selector: string, opts: SynthKtpOpts = SEDANG) {
  await page.evaluate(`(async () => {
    const blob = await (${drawSyntheticKtp.toString()})(${JSON.stringify(KTP_SINTETIS)}, ${JSON.stringify(opts)});
    const input = document.querySelector(${JSON.stringify(selector)});
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'ktp-sintetis.jpg', { type: 'image/jpeg' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
}
