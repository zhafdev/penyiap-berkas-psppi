# Penyiap Berkas Pelantikan PSPPI FT UGM

Aplikasi web statis yang menyiapkan foto, biodata, dan berkas pendaftaran pelantikan calon insinyur sebelum diunggah ke SIMASTER, supaya berkas sesuai panduan verifikator Fakultas dan DPP UGM sejak percobaan pertama.

Semua pemrosesan terjadi di perangkat pengguna. Tidak ada server, database, analytics, atau CDN saat runtime (UU No. 27/2022 tentang PDP dan Peraturan Rektor UGM 13/2025). Alat ini membantu persiapan; keputusan akhir tetap ada pada verifikator.

Prototipe Perancangan Terpadu Kelompok 7.

## Alur aplikasi

1. **Langkah 1 · Unggah berkas.** Ijazah S1, KTP/KITAS, SKL, dan dokumen perubahan nama (opsional). Berkas boleh berupa PDF, JPG, PNG, WEBP, HEIC, atau beberapa foto sekaligus. Alat mengubahnya menjadi PDF ≤ 2 MB tanpa membuat tulisan sulit dibaca. Halaman bisa diputar, dipotong, diurutkan, dan dihapus. OCR memeriksa apakah jenis dokumennya benar.
2. **Langkah 1b · Foto formal.** Latar hampir putih diubah menjadi #FFFFFF, foto dipotong 3:4 dengan proporsi wajah 25–30%, lalu disimpan sebagai JPG ≤ 2 MB. Warna pakaian, gigi, pose, kacamata gelap, masker, dan indikasi foto repro juga diperiksa. Wajah dan pakaian tidak diubah.
3. **Langkah 2 · Biodata.** Isian terisi otomatis dari OCR ijazah dan KTP, lalu dirapikan dan divalidasi. Nama dibaca dari baris "Nama" di KTP, lalu dicari di ijazah S1: rangkaian kata ijazah yang paling mirip (toleran salah baca OCR dan beda spasi) menjadi acuan, beserta formatnya di ijazah (huruf besar/kecil, apostrof, tanda hubung, gelar). Jika nama KTP tidak ditemukan di ijazah, isian memakai nama KTP dan ditandai Perhatikan. Ijazah, KTP, dan isian dicek silang dengan diff per karakter. Setiap isian punya tombol salin.
4. **Langkah 3 · SIMASTER.** Daftar centang langkah unggah.
5. **Ringkasan.** "Siap unggah sesuai panduan" hanya muncul jika tidak ada butir Perbaiki, semua isian wajib terisi, dan semua centang manual dicentang.

## Tampilan

Tampilan mengikuti situs resmi PSPPI FT UGM (psppi.ft.ugm.ac.id/latar-belakang/): Open Sans 16 px untuk isi, Lora tebal untuk judul dengan garis kuning pendek, header biru #083D62 dengan bilah atas #1A2D42, aksen kuning #FDCB2C, dan footer dua lapis. Font disimpan lokal, tanpa CDN. Font khusus UGM (Gama Serif) tidak disertakan; nama institusi di header memakai Lora huruf kapital. Logo UGM (`public/brand/ugm-logo.png`) diambil dari situs PSPPI atas persetujuan tim. Bilah atas menyatakan bahwa halaman ini prototipe, bukan layanan resmi PSPPI.

## Menjalankan lokal

Perlu Node.js 22 atau lebih baru.

```powershell
npm install
```

```powershell
npm run dev
```

`npm install` otomatis menyalin aset runtime dari `node_modules` ke `public/` lewat `scripts/copy-assets.mjs`. Aset itu adalah model deteksi wajah, data pdf.js (CMap, font, wasm, ICC), serta worker, core, dan data bahasa tesseract. Semuanya di-self-host. Folder `public/models`, `public/pdfjs`, dan `public/tesseract` tidak ikut di-commit karena dibuat ulang saat `npm install`.

## Tes

Tes unit (Vitest), meliputi formatter, validator, parser, pipeline foto dengan potret sintetis, kompresi dokumen, dan metrik mode uji:

```powershell
npm test
```

Tes e2e (Playwright terhadap build produksi), termasuk DR-08. Jalankan `npx playwright install chromium` sekali sebelum tes pertama.

```powershell
npm run test:e2e
```

Tes OCR KTP (`tests/e2e/ocr-ktp.spec.ts`) menjalankan OCR sungguhan di peramban pada KTP sintetis berdata fiktif (motif latar, pas foto, NIK dengan digit 5 dan 6, RW 009) dan memeriksa NIK dan alamat persis.

Tes DR-08 (`tests/e2e/dr08-network.spec.ts`) menjalankan seluruh alur dengan berkas fiktif yang dibuat di dalam halaman: KTP, ijazah, PDF SKL, foto, isian, dan unduh ZIP. Tes ini mencatat semua request, termasuk dari Web Worker, dan **gagal** jika:
- ada request ke asal lain;
- ada request selain GET atau request yang membawa body;
- ada data di localStorage atau IndexedDB.

Tes ini juga memastikan request dari worker (tesseract, model wajah, pdf.js) benar-benar tercatat, dan bahwa CSP halaman menolak `fetch` ke luar.

## Deploy ke GitHub Pages

Workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) berjalan setiap ada push ke `main`. Urutannya: tes unit, build, tes e2e (termasuk DR-08), lalu deploy `dist/` ke GitHub Pages. Jika ada tes yang gagal, deploy dibatalkan.

1. Buat repositori di GitHub, lalu push branch `main`.
2. Buka **Settings → Pages**, lalu pilih **Source: GitHub Actions**.
3. Tunggu workflow **Uji dan deploy** selesai. Alamatnya muncul di ringkasan workflow, misalnya `https://<akun>.github.io/<repo>/`.

Build memakai `base: './'` (jalur relatif), jadi aplikasi berjalan di subfolder repo tanpa konfigurasi tambahan. GitHub Pages tidak mengizinkan header khusus, jadi CSP dipasang lewat tag `<meta>` di `index.html`: `connect-src 'self'` dan tanpa `unsafe-eval`. Hasil build juga bisa disajikan dari host statis lain dengan menyalin isi `dist/`.

## Memperbarui aturan

Semua ambang ada di [`src/rules/rules.json`](src/rules/rules.json), termasuk:
- ukuran file, rasio, proporsi wajah, dan toleransi warna;
- daftar gelar dan provinsi;
- pola klasifikasi dokumen, checklist per dokumen, langkah SIMASTER, dan target penerimaan.

Setiap periode:

1. Ubah nilainya, lalu naikkan `version` serta `updated`.
2. Jika sumbernya baru, tambahkan ke `sources` dan rujuk lewat `source`.
3. Jalankan `npm test`. Tes `rules.test.ts` menolak nilai yang tidak konsisten, misalnya min > max, ukuran output tidak 3:4, atau sumber yang tidak terdaftar.

Saat mengedit pola regex di JSON, tulis `\\b` (dua garis miring terbalik) untuk batas kata.

## Perlu dikonfirmasi ke admin PSPPI (`TODO_CONFIRM`)

| Kunci | Hal yang belum pasti | Nilai sementara |
|---|---|---|
| `documents.*.formats`, `documents.*.maxBytes` | Format dan batas ukuran SIMASTER untuk ijazah, KTP, SKL, dokumen perubahan nama | PDF, 2 MB per berkas |
| `photo.face.definition` | Definisi tepat "proporsi wajah 25–30%" | Puncak kepala sampai dagu ÷ tinggi foto; titik tengah foto di antara bibir dan dagu |
| `dateFormats` | Format tanggal di isian SIMASTER | DD-MM-YYYY dan "1 Maret 1985" |
| `links.panduan` | Alamat lengkap artikel panduan verifikator | Halaman utama sobat.ft.ugm.ac.id |
| `simaster.steps` | Urutan dan nama menu SIMASTER | Dari panduan verifikator dan arahan admin |

## Perlu dikalibrasi dengan data sungguhan (`KALIBRASI`)

Ambang berikut baru diuji pada data sintetis. Hasilnya berupa indikasi "Perhatikan" yang tidak memblokir, tetapi perlu disetel dengan foto relawan dan dokumen sungguhan lewat mode uji. Letakkan file-nya di `tests/private/`, yang tidak ikut di-commit.

- `photo.attire.regions`: posisi sampel kemeja, dasi, jas, dan jilbab (satuan lebar rahang dari titik dagu).
- `photo.attire.white` / `black`: batas L* dan kroma untuk "putih" dan "hitam".
- `photo.faceChecks`: batas kemiringan, menoleh, gigi, kacamata gelap, dan masker.
- `photo.quality.moireMax`, `screenBorder`: indikasi foto repro/scan.
- `classify`, `ocr.lowConf`: klasifikasi dokumen dan ambang "cek ulang" OCR.

## Kriteria penerimaan dan cara uji

| DR | Kriteria | Cara uji di repo ini |
|---|---|---|
| DR-01 | Recall ketidaksesuaian ≥ 0,85 per aturan | Mode uji: uji foto (latar, proporsi, bahu) dan uji isian (nama/TTL, LinkedIn) |
| DR-02 | False rejection ≤ 10% pada berkas yang benar | Mode uji: FRR per aturan dan keseluruhan |
| DR-03 | 100% aturan deterministik benar | `npm test` (`biodata.test.ts`, `docs.test.ts`, `rules.test.ts`) |
| DR-04 | Hasil foto ≤ 10 detik di HP kelas menengah | Mode uji di HP: p95 waktu per foto |
| DR-05 | Penyiapan ≤ 5 menit; tidak ada masalah heuristik berskor ≥ 3 | Mode uji: studi waktu dan evaluasi heuristik |
| DR-07 | 100% Perbaiki disertai langkah perbaikan; ≥ 90% foto hasil perbaikan lolos | Tes unit (setiap Perbaiki punya `fix`) dan mode uji (lolos + audit piksel) |
| DR-08 | Tidak ada request yang memuat isi berkas | `npm run test:e2e` |

## Privasi dan data

- Berkas, foto, dan hasil OCR hanya ada di memori halaman. Menutup halaman menghapus semuanya.
- Dari KTP hanya diambil NIK, nama, tempat/tanggal lahir, alamat, dan kewarganegaraan. Agama, status perkawinan, pekerjaan, golongan darah, dan jenis kelamin tidak diambil. Teks OCR mentah tidak pernah ditampilkan.
- Tidak ada yang disimpan ke localStorage atau IndexedDB, kecuali pengguna mencentang "Ingat isian di perangkat ini". Yang disimpan dalam kasus itu hanya isian biodata, jenis pakaian, dan centang. "Hapus semua data" menghapusnya.
- tesseract.js dipakai dengan `cacheMethod: 'none'`, dan `corePath`/`langPath` menunjuk ke aset sendiri.

## Rincian teknis

**Foto**
- Deteksi wajah dan 68 landmark memakai @vladmandic/face-api (tiny detector dan landmark tiny), berjalan di Web Worker dengan OffscreenCanvas.
- WebGL dipakai jika berfungsi; jika shader gagal (sebagian HP dan Chromium headless), otomatis pindah ke CPU.
- Model dipanaskan saat bagian foto mendekati layar.

**Dokumen**
- pdf.js merender PDF, pdf-lib menyusun PDF, dan JSZip membuat "Unduh semua".
- Kompresi menurunkan kualitas JPEG dulu, lalu resolusi. Resolusi tidak pernah di bawah `max(minLongSidePx, minDpi × assumedLongSideIn)`, sekitar 150 dpi untuk A4.
- Jika berkas tetap terlalu besar, alat melaporkan Perbaiki dengan langkahnya.

**HEIC**
- Safari membukanya sendiri.
- Peramban lain memakai libheif (wasm) di worker terpisah, karena libheif memakai `new Function` sementara CSP halaman melarang eval.
- Sudah diuji dengan satu file HEIC asli di Chrome.

**OCR**
- tesseract.js (ind + eng, LSTM `best_int`) di worker, dimuat saat dokumen pertama masuk.
- Jika worker macet atau crash (misalnya kehabisan memori), OCR dibatasi waktu, worker dibuat ulang, dan dicoba sekali lagi. Jika tetap gagal, statusnya menjadi "Cek sendiri".
- KTP dibaca dua tahap. Pass pertama (seluruh halaman) mencari label dan posisi baris. Pass kedua membaca ulang area nilai NIK, RT/RW, Alamat, Kel/Desa, dan Kecamatan: dipotong dari kanvas asli mulai setelah titik dua sampai sebelum pas foto (batas kanan dari proporsi kartu dan posisi label/kop), diperbesar dengan interpolasi halus, abu-abu tanpa binarisasi. NIK (eng, satu baris, hanya angka) dan RT/RW (satu baris, angka dan "/") dibaca pada 3 skala lalu divoting per digit; Alamat, Kel/Desa, dan Kecamatan dibaca sebagai blok dan diambil teks yang paling disepakati. Tiga varian tambahan (kontras berbeda) hanya dibaca untuk area yang belum sepakat. Baris yang labelnya tidak terbaca diperkirakan dari jarak antarbaris.
- Tanggal lahir hanya dipakai untuk memilih di antara digit NIK yang benar-benar terbaca, tidak pernah mengganti digit. Bacaan yang tidak sepakat, atau pass kedua yang gagal (dipakai hasil pass pertama), ditandai "cek ulang". Parameter tesseract dan bahasa dipulihkan setelah pass kedua; jika gagal, worker dibuat ulang.
- Alamat hanya dari empat baris KTP (Alamat, RT/RW, Kel/Desa, Kecamatan), tanpa kabupaten/kota dan provinsi dari kop, title case dengan singkatan dirapikan (Kp., Jl., Gg., Dsn., Ds., Perum.). Kata di area pas foto, token simbol, kata yang terpisah jauh, dan kata dengan tinggi tidak wajar dibuang.

## Mode uji (Bab V laporan)

Buka `#mode-uji` di belakang alamat aplikasi, misalnya `http://localhost:5173/#mode-uji`. Halaman ini tidak ditautkan dari navigasi utama, dan semua proses tetap di perangkat. Unduh hasil sebagai CSV sebelum menutup halaman. Target diambil dari `acceptance` di rules.json, dan setiap bagian punya tombol "Unduh contoh CSV".

1. **Uji foto** (DR-01, DR-02, DR-04, DR-07). Pilih banyak foto dan CSV `file,profil,latar_ok,proporsi_ok,bahu_ok,dasi_ok,gigi_ok`. Kolom `jas_ok`, `kemeja_ok`, `pose_ok`, dan `warna_ok` juga dikenali. Tanpa CSV, label dibaca dari nama file: `ok_…` atau `salah-latar+bahu_…`, dengan awalan opsional `pria-`/`wanita-`/`jilbab-`. Hasilnya:
   - confusion matrix, recall, FRR, presisi, dan akurasi per aturan;
   - FRR keseluruhan pada foto yang benar;
   - waktu per foto (rata-rata, p95, maks);
   - persentase foto yang lolos tanpa Perbaiki;
   - audit piksel: berapa piksel di luar latar yang berubah. Targetnya 0; pita tepi 2 px diabaikan karena memang dihaluskan.

   Positif berarti tidak sesuai. Butir "Cek sendiri" atau wajah yang tidak terdeteksi dihitung sebagai tidak terdeteksi. Aturan wajib dianggap terdeteksi jika berstatus Perbaiki; aturan indikasi (dasi, gigi, jas, kemeja, pose) jika berstatus Perhatikan.
2. **Uji isian biodata** (DR-01 nama/TTL dan LinkedIn, DR-03). CSV `id,nama_isian,nama_ijazah,tempat_isian,tempat_ijazah,tanggal_isian,tanggal_ijazah,nik,linkedin,nama_ok,ttl_ok,linkedin_ok,nik_ok`. Penilaiannya memakai validator dan cek silang yang sama dengan aplikasi.
3. **Uji OCR**. Dokumen dan CSV kunci jawaban `file,jenis,nama,tempat,tanggal,nik`. Hasilnya akurasi tepat-sama per isian (setelah dirapikan ke format SIMASTER) dan character error rate.
4. **Studi waktu dan evaluasi heuristik** (DR-05). Tombol Mulai/Selesai per penguji, serta pencatatan masalah heuristik Nielsen dengan skor 0–4.

Untuk DR-04, jalankan uji foto langsung di HP kelas menengah, bukan di laptop.

## Struktur

```
src/
  rules/        rules.json + validator
  photo/        background, metrics, pipeline (murni), checks, detect, session, worker, client
  docs/         plan (batas resolusi), fit (kompresi), pdf, render, load (pdf.js, HEIC), worker
  ocr/          engine (tesseract), ktpParser, ktpLayout, ktpRefine, ktpRead, ijazahParser, classify
  biodata/      fields (formatter + validator), dates, diff, crossCheck
  test-mode/    mode uji: csv, labels, metrics, evaluate, timeStudy
  core/         tipe hasil pemeriksaan (Lolos / Perbaiki / Perhatikan / Cek sendiri), nama file
  ui/           langkah-langkah halaman, ringkasan, penyimpanan opsional
  util/         helper canvas (thread utama dan Web Worker)
tests/
  unit/         Vitest
  e2e/          Playwright (DR-08)
  fixtures/     potret sintetis (bukan foto orang sungguhan)
  browser/      probe dan fixture kecil untuk pengecekan di peramban
reference/prototype-v1/   prototipe awal, hanya acuan
```

## Lisensi pustaka pihak ketiga

| Pustaka | Lisensi |
|---|---|
| @vladmandic/face-api | MIT |
| tesseract.js, tesseract.js-core | Apache-2.0 |
| pdfjs-dist | Apache-2.0 |
| pdf-lib | MIT |
| JSZip | MIT atau GPL-3.0 |
| libheif-js | LGPL-3.0 (dimuat sebagai modul terpisah di worker sendiri) |
| Data bahasa @tesseract.js-data/ind dan eng | MIT |
| @fontsource/open-sans, @fontsource/lora (font Open Sans dan Lora, disimpan lokal) | SIL OFL 1.1 |
