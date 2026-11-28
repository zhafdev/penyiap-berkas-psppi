# Penyiap Berkas Pelantikan PSPPI FT UGM

Aplikasi web statis yang menyiapkan foto, biodata, dan berkas pendaftaran pelantikan calon insinyur sebelum diunggah ke SIMASTER. Semua pemrosesan terjadi di perangkat pengguna; tidak ada server, database, analytics, atau CDN saat runtime.

> Status: **tahap 6 dari 7**: aplikasi lengkap (foto, dokumen, OCR dan biodata, langkah SIMASTER, ringkasan) dan mode uji untuk Bab V. Tes DR-08 dan panduan deploy menyusul di tahap 7.

## Menjalankan lokal

Perlu Node.js 22 atau lebih baru.

```powershell
npm install
```

```powershell
npm run dev
```

`npm install` otomatis menyalin aset runtime dari `node_modules` ke `public/` (`scripts/copy-assets.mjs`): model deteksi wajah, data pdf.js, serta worker, core, dan data bahasa tesseract. Semuanya di-self-host; tidak ada CDN saat runtime.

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
| `links.panduan` | Alamat lengkap artikel panduan verifikator | Halaman utama sobat.ft.ugm.ac.id |
| `simaster.steps` | Urutan dan nama menu SIMASTER | Dari panduan verifikator dan arahan admin |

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
- HEIC dari iPhone: Safari membukanya sendiri; peramban lain memakai libheif (wasm, LGPL-3.0) di Web Worker terpisah. Sudah diuji dengan satu file HEIC asli di Chrome.

## OCR dan biodata

- tesseract.js (ind + eng, LSTM `best_int`) berjalan di Web Worker. `corePath` dan `langPath` selalu menunjuk ke aset sendiri (tanpa itu tesseract.js memuat dari CDN), dan `cacheMethod: 'none'` mencegah penyimpanan ke IndexedDB. OCR baru dimuat saat dokumen pertama masuk.
- Halaman pertama ijazah, KTP, dan SKL dibaca untuk klasifikasi jenis dokumen (`classify` di rules.json; hanya peringatan). Ijazah dan KTP juga mengisi biodata otomatis.
- Minimisasi data: dari KTP hanya diambil NIK, nama, tempat/tanggal lahir, alamat, dan kewarganegaraan. Baris agama, status perkawinan, pekerjaan, golongan darah, dan jenis kelamin dilewati. Teks OCR mentah tidak pernah ditampilkan atau disimpan.
- Isian berkeyakinan di bawah `ocr.lowConf` ditandai "cek ulang" dan menampilkan potongan gambar asal. Semua isian tetap bisa diedit; isian yang diketik pengguna tidak ditimpa hasil OCR.
- Cek silang ijazah S1 (acuan) vs KTP vs isian, dengan diff per karakter (huruf hilang, spasi, apostrof) dan tanggal di NIK (+40 untuk perempuan).

## Ringkasan, langkah SIMASTER, dan data di perangkat

- Ringkasan lengket di bawah menghitung butir Perbaiki, Belum diisi, dan Cek sendiri. "Siap unggah sesuai panduan" hanya muncul jika tidak ada Perbaiki, semua wajib terisi, dan semua centang manual dicentang. Butir Perhatikan tidak memblokir. "Lihat butir yang belum beres" menggulir dan memfokuskan butir pertama; "Rincian" menampilkan daftar per bagian.
- Langkah 3 (SIMASTER) diambil dari `simaster` di rules.json; langkah pencatatan di Google Sheet hanya muncul untuk perbaikan setelah verifikasi.
- Secara bawaan tidak ada yang disimpan. Jika pengguna mencentang "Ingat isian di perangkat ini", isian biodata, jenis pakaian, dan centang disimpan di localStorage (`penyiap-berkas-psppi`); berkas, foto, dan hasil OCR tidak pernah disimpan. "Hapus semua data" menghapus penyimpanan dan memuat ulang halaman.

## Mode uji (Bab V laporan)

Buka `#mode-uji` di belakang alamat aplikasi (misalnya `http://localhost:5173/#mode-uji`). Halaman ini tidak ditautkan dari navigasi utama, dan semua proses tetap di perangkat. Unduh hasil sebagai CSV sebelum menutup halaman. Target diambil dari `acceptance` di rules.json. Setiap bagian punya tombol "Unduh contoh CSV".

1. **Uji foto** (DR-01, DR-02, DR-04, DR-07). Pilih banyak foto dan CSV `file,profil,latar_ok,proporsi_ok,bahu_ok,dasi_ok,gigi_ok` (kolom `jas_ok`, `kemeja_ok`, `pose_ok`, `warna_ok` juga dikenali). Tanpa CSV, label dibaca dari nama file: `ok_…` atau `salah-latar+bahu_…`, dengan awalan opsional `pria-`/`wanita-`/`jilbab-`. Hasilnya:
   - confusion matrix, recall, FRR, presisi, dan akurasi per aturan;
   - FRR keseluruhan pada foto yang benar;
   - waktu per foto (rata-rata, p95, maks);
   - persentase foto yang lolos tanpa Perbaiki;
   - audit piksel: berapa piksel di luar latar yang berubah (target 0; pita tepi 2 px diabaikan karena memang dihaluskan).

   Positif = tidak sesuai. Butir "Cek sendiri" atau wajah tidak terdeteksi dihitung sebagai tidak terdeteksi. Aturan wajib terdeteksi jika Perbaiki; aturan indikasi (dasi, gigi, jas, kemeja, pose) jika Perhatikan.
2. **Uji isian biodata** (DR-01 nama/TTL dan LinkedIn, DR-03). CSV `id,nama_isian,nama_ijazah,tempat_isian,tempat_ijazah,tanggal_isian,tanggal_ijazah,nik,linkedin,nama_ok,ttl_ok,linkedin_ok,nik_ok`, dinilai dengan validator dan cek silang yang sama dengan aplikasi.
3. **Uji OCR**. Dokumen dan CSV kunci jawaban `file,jenis,nama,tempat,tanggal,nik`. Hasilnya akurasi tepat-sama per isian (setelah dirapikan ke format SIMASTER) dan character error rate.
4. **Studi waktu dan evaluasi heuristik** (DR-05). Tombol Mulai/Selesai per penguji, serta pencatatan masalah heuristik (heuristik Nielsen, skor 0–4).

Untuk DR-04, jalankan uji foto langsung di HP kelas menengah, bukan di laptop.

## Struktur

```
src/
  rules/        rules.json + validator
  photo/        background, metrics, pipeline (murni), checks, detect, session, worker, client
  docs/         plan (batas resolusi), fit (kompresi), pdf, render, load (pdf.js, HEIC), worker
  ocr/          engine (tesseract), ktpParser, ijazahParser, classify
  biodata/      fields (formatter + validator), dates, diff, crossCheck
  test-mode/    mode uji: csv, labels, metrics, evaluate, timeStudy
  core/         tipe hasil pemeriksaan (Lolos / Perbaiki / Perhatikan / Cek sendiri)
  ui/           langkah-langkah halaman dan ringkasan status
  util/         helper canvas (thread utama dan Web Worker)
tests/
  unit/         Vitest
  fixtures/     potret sintetis (bukan foto orang sungguhan)
reference/prototype-v1/   prototipe awal, hanya acuan
```

Foto relawan untuk kalibrasi diletakkan di `tests/private/` (tidak ikut di-commit).
