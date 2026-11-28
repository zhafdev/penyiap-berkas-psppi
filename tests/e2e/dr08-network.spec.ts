import { expect, test, type Request } from '@playwright/test';
import { putGenerated } from './helpers';

/**
 * DR-08: tidak ada request jaringan yang memuat isi berkas.
 * Semua request (halaman, Web Worker, pdf.js, tesseract, model) dicatat sejak halaman dibuka.
 * Tes gagal jika ada request ke asal lain, atau request selain GET aset statis (misalnya POST),
 * atau request yang membawa body. Data yang dipakai fiktif dan dibuat di dalam halaman.
 */
test('DR-08: seluruh alur hanya memuat aset statis dari asal sendiri', async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const seen: { url: string; method: string; hasBody: boolean; from: string }[] = [];
  const record = (from: string) => (r: Request) => seen.push({ url: r.url(), method: r.method(), hasBody: !!r.postDataBuffer(), from });
  context.on('request', record('context'));
  page.on('worker', (w) => w.url() && seen.push({ url: w.url(), method: 'GET', hasBody: false, from: 'worker' }));
  // Jaring pengaman: request ke asal lain diblokir (dan tetap tercatat di atas sehingga tes gagal).
  await context.route((u) => !u.href.startsWith(origin) && !/^(data|blob):/.test(u.protocol), (route) => route.abort());

  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Langkah 1 · Unggah berkas/ })).toBeVisible();

  // Langkah 1: dokumen (gambar → PDF, PDF → pdf.js), OCR KTP dan ijazah.
  await putGenerated(page, 'input[data-in="ktp"]', 'ktp');
  await putGenerated(page, 'input[data-in="ijazah"]', 'ijazah');
  await putGenerated(page, 'input[data-in="skl"]', 'pdf');
  // Langkah 1b: foto (detektor wajah dan landmark di worker).
  await page.locator('input[name=profil][value=pria]').check();
  await putGenerated(page, '#fotoIn', 'foto');

  // Biodata terisi otomatis dari OCR (bukti OCR berjalan di perangkat).
  await expect(page.locator('#in-nik')).toHaveValue('3573015708920003', { timeout: 120_000 });
  await expect(page.locator('#in-nama')).toHaveValue(/DEWI LESTARI/i, { timeout: 120_000 });
  await expect(page.locator('#fotoStatus')).toContainText(/detik/, { timeout: 120_000 });
  await expect(page.locator('[data-status="skl"]')).toContainText('PDF', { timeout: 60_000 });

  // Isian manual, salin, dan unduh semua (ZIP dibuat di peramban).
  await page.locator('#in-ayah').fill('Budi Lestari');
  await page.locator('#in-kodepos').fill('65112');
  await page.locator('#in-linkedin').fill('linkedin.com/in/dewi-lestari');
  const dl = page.waitForEvent('download');
  await page.locator('#dlAll').click();
  const zip = await dl;
  expect(zip.suggestedFilename()).toBe('berkas_pelantikan_dewi_lestari.zip');

  // Tidak ada yang tersimpan tanpa persetujuan.
  const stored = await page.evaluate(async () => ({ ls: Object.keys(localStorage).length, idb: (await indexedDB.databases()).length }));
  expect(stored).toEqual({ ls: 0, idb: 0 });

  await page.waitForTimeout(1000);
  const external = seen.filter((r) => !r.url.startsWith(origin) && !/^(data|blob):/.test(r.url));
  const nonGet = seen.filter((r) => r.method !== 'GET' || r.hasBody);
  // Bukti bahwa request dari dalam worker ikut tercatat: data bahasa tesseract dan model wajah diambil oleh worker.
  const urls = seen.map((r) => r.url);
  expect(urls.some((u) => u.includes('/tesseract/lang/ind.traineddata.gz')), 'request worker tesseract tercatat').toBe(true);
  expect(urls.some((u) => u.includes('/models/face/tiny_face_detector_model')), 'request worker foto tercatat').toBe(true);
  expect(urls.some((u) => /pdf\.worker/.test(u)), 'worker pdf.js tercatat').toBe(true);

  test.info().annotations.push({ type: 'requests', description: `${seen.length} request, semuanya ke ${origin}` });
  expect(external, `request ke luar: ${external.map((r) => r.url).join(', ')}`).toEqual([]);
  expect(nonGet, `request bukan GET atau membawa body: ${nonGet.map((r) => `${r.method} ${r.url}`).join(', ')}`).toEqual([]);
});

test('DR-08: halaman menolak koneksi ke luar lewat CSP', async ({ page }) => {
  await page.goto('/');
  const blocked = await page.evaluate(async () => {
    try { await fetch('https://example.com/', { mode: 'no-cors' }); return false; } catch { return true; }
  });
  expect(blocked).toBe(true);
});
