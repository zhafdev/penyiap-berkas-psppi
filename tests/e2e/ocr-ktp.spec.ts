import { expect, test } from '@playwright/test';
import { KTP_SINTETIS, putSyntheticKtp } from './ktpSynth';

/**
 * OCR sungguhan di peramban pada KTP sintetis (data fiktif): NIK yang memuat 5 dan 6,
 * RW 009, alamat berformat "KP.X" dengan pas foto dan motif latar di sebelahnya.
 */
test('OCR KTP: NIK, RT/RW, dan alamat terbaca bersih', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Langkah 1 · Unggah berkas/ })).toBeVisible();

  const t0 = Date.now();
  await putSyntheticKtp(page, 'input[data-in="ktp"]');
  await expect(page.locator('#bioOcr')).toHaveText(/^Terisi otomatis dari/, { timeout: 150_000 });
  await expect(page.locator('#in-alamat')).not.toHaveValue('', { timeout: 30_000 });
  const ms = Date.now() - t0;

  const got = await page.evaluate(() => ({
    nik: (document.querySelector('#in-nik') as HTMLInputElement).value,
    nikSrc: document.querySelector('[data-src="nik"]')!.textContent,
    alamat: (document.querySelector('#in-alamat') as HTMLTextAreaElement).value,
    alamatSrc: document.querySelector('[data-src="alamat"]')!.textContent,
  }));
  console.log(`[ocr-ktp] ${test.info().project.name}: ${(ms / 1000).toFixed(1)} s dari unggah sampai biodata terisi`, JSON.stringify(got));
  test.info().annotations.push({ type: 'waktu', description: `${ms} ms` });

  expect(got.nik).toBe(KTP_SINTETIS.nik);
  expect(got.nikSrc).not.toMatch(/yakin 0%/);
  expect(got.alamat).toBe(KTP_SINTETIS.alamatDiharapkan);
});
