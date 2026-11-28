# Penyiap Berkas Pelantikan PSPPI FT UGM

Aplikasi web statis yang menyiapkan foto, biodata, dan berkas pendaftaran pelantikan calon insinyur sebelum diunggah ke SIMASTER. Semua pemrosesan terjadi di perangkat pengguna; tidak ada server, database, analytics, atau CDN saat runtime.

> Status: **tahap 2 dari 7**: pipeline foto dengan 68 landmark, pemeriksaan warna pakaian, gigi, pose, kacamata gelap, masker, dan indikasi foto repro. README lengkap (deploy, mode uji) menyusul di tahap 7.

## Menjalankan lokal

Perlu Node.js 22 atau lebih baru.

```powershell
npm install
```

```powershell
npm run dev
```

`npm install` otomatis menyalin model deteksi wajah dari `node_modules` ke `public/models/` (`scripts/copy-assets.mjs`).

```powershell
npm test
```

```powershell
npm run build
```

Hasil build ada di `dist/` dan bisa disajikan dari host statis mana pun.

## Memperbarui aturan

Semua ambang ada di [`src/rules/rules.json`](src/rules/rules.json): ukuran file, rasio, proporsi wajah, toleransi warna, daftar gelar, dan daftar provinsi. Setiap periode:

1. Ubah nilainya dan naikkan `version` serta `updated`.
2. Jika sumbernya baru, tambahkan ke `sources` dan rujuk lewat `source`.
3. Jalankan `npm test`. Tes `rules.test.ts` menolak nilai yang tidak konsisten (misalnya min > max, ukuran output tidak 3:4, atau sumber yang tidak terdaftar).

## Perlu dikonfirmasi ke admin PSPPI (`TODO_CONFIRM`)

| Kunci | Hal yang belum pasti | Nilai sementara |
|---|---|---|
| `documents.*.formats`, `documents.*.maxBytes` | Format dan batas ukuran SIMASTER untuk ijazah, KTP, SKL, dokumen perubahan nama | PDF, 2 MB per berkas |
| `photo.face.definition` | Definisi tepat "proporsi wajah 25–30%" | Puncak kepala sampai dagu ÷ tinggi foto; titik tengah foto di antara bibir dan dagu |
| `dateFormats` | Format tanggal di isian SIMASTER | DD-MM-YYYY dan "1 Maret 1985" |

## Perlu dikalibrasi dengan foto relawan (`KALIBRASI`)

Ambang di `photo.attire` dan `photo.faceChecks` baru diuji pada potret sintetis. Hasilnya berupa indikasi "Perhatikan" yang tidak memblokir, tetapi posisi kotak sampel dan ambangnya perlu disetel dengan foto relawan sungguhan (letakkan di `tests/private/`):

- `photo.attire.regions`: posisi sampel kemeja, dasi, jas, dan jilbab (satuan lebar rahang dari titik dagu).
- `photo.attire.white` / `black`: batas L* dan kroma untuk "putih" dan "hitam".
- `photo.faceChecks`: batas kemiringan, menoleh, gigi, kacamata gelap, dan masker.
- `photo.quality.moireMax`, `screenBorder`: indikasi foto repro/scan.

## Struktur

```
src/
  rules/        rules.json + validator
  photo/        background, metrics, pipeline (murni), checks, detect, session, worker, client
  core/         tipe hasil pemeriksaan (Lolos / Perbaiki / Perhatikan / Cek sendiri)
  ui/           langkah-langkah halaman dan ringkasan status
  util/         helper canvas (thread utama dan Web Worker)
tests/
  unit/         Vitest
  fixtures/     potret sintetis (bukan foto orang sungguhan)
reference/prototype-v1/   prototipe awal, hanya acuan
```

Foto relawan untuk kalibrasi diletakkan di `tests/private/` (tidak ikut di-commit).
