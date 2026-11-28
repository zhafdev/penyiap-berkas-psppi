import { defineConfig, devices } from '@playwright/test';

// Tes e2e berjalan terhadap build produksi (dist/) yang disajikan `vite preview`,
// supaya yang diuji sama dengan yang di-deploy.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 180_000,
  expect: { timeout: 60_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173/',
    acceptDownloads: true,
    // Trace dimatikan: merekam semua respons besar (data OCR, model) memakan memori.
    trace: 'off',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'hp', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173/',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
