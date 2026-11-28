import { defineConfig } from 'vitest/config';

// Semua aset (model, worker, wasm) di-bundle atau disalin ke public/, tidak ada CDN saat runtime.
export default defineConfig({
  base: process.env.BASE_PATH ?? './',
  worker: { format: 'es' },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 2500 },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
