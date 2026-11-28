# Penyiap Berkas Pelantikan PSPPI FT UGM

Aplikasi web statis yang menyiapkan foto, biodata, dan berkas pendaftaran pelantikan calon insinyur sebelum diunggah ke SIMASTER. Semua pemrosesan terjadi di perangkat pengguna; tidak ada server, database, analytics, atau CDN saat runtime.

> Status: **tahap 3 dari 7**: pipeline foto (tahap 1–2) dan konversi dokumen: gambar, HEIC, atau PDF menjadi PDF ≤ batas ukuran tanpa melewati lantai keterbacaan, dengan putar, potong, urutkan halaman, dan unduh satuan atau ZIP. README lengkap (deploy, mode uji) menyusul di tahap 7.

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

## Konversi dokumen

- Gambar (JPG, PNG, WEBP, HEIC) dan PDF diubah menjadi satu PDF per dokumen. Beberapa file digabung sesuai urutan halaman.
- PDF yang sudah ≤ batas dan tidak diubah dipakai apa adanya. PDF yang lebih besar dirender ulang lalu dikompres.
- Kompresi menurunkan kualitas JPEG dulu (`documents.compression.qualities`), lalu resolusi bertahap. Resolusi tidak pernah turun di bawah `max(minLongSidePx, minDpi × assumedLongSideIn)` (sekitar 150 dpi untuk A4). Jika tetap terlalu besar, alat melaporkan Perbaiki dengan langkahnya, bukan diam-diam merusak keterbacaan.
- HEIC dari iPhone: Safari membukanya sendiri; peramban lain memakai libheif (wasm, LGPL-3.0) di Web Worker terpisah. **Belum diuji dengan file HEIC asli** (hanya jalur muat dan parsing kontainer yang sudah diuji).
- Klasifikasi jenis dokumen dengan OCR menyusul di tahap 4.

## Struktur

```
src/
  rules/        rules.json + validator
  photo/        background, metrics, pipeline (murni), checks, detect, session, worker, client
  docs/         plan (batas resolusi), fit (kompresi), pdf, render, load (pdf.js, HEIC), worker
  core/         tipe hasil pemeriksaan (Lolos / Perbaiki / Perhatikan / Cek sendiri)
  ui/           langkah-langkah halaman dan ringkasan status
  util/         helper canvas (thread utama dan Web Worker)
tests/
  unit/         Vitest
  fixtures/     potret sintetis (bukan foto orang sungguhan)
reference/prototype-v1/   prototipe awal, hanya acuan
```

Foto relawan untuk kalibrasi diletakkan di `tests/private/` (tidak ikut di-commit).
