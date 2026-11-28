import type { Worker as TWorker } from 'tesseract.js';
import { ctx2d, makeCanvas, type AnyCanvas } from '../util/canvas';
import type { OcrLine, OcrPage } from './types';

const asset = (p: string) => new URL(`${import.meta.env.BASE_URL}${p}`, document.baseURI).href;

let worker: Promise<TWorker> | null = null;
let queue: Promise<unknown> = Promise.resolve();
/** Galat dari dalam worker tesseract (misalnya wasm kehabisan memori → "Aborted()"). */
let workerError: ((e: Error) => void) | null = null;

const INIT_TIMEOUT = 60_000, JOB_TIMEOUT = 90_000;

/** Promise yang gagal jika melewati batas waktu atau worker melaporkan galat. */
function guarded<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((res, rej) => {
    const t = setTimeout(() => rej(new Error(`${what} melebihi ${ms / 1000} detik`)), ms);
    workerError = (e) => { clearTimeout(t); rej(e); };
    p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); });
  });
}

/** Menghentikan worker yang macet supaya permintaan berikutnya membuat worker baru. */
async function resetWorker() {
  const w = worker;
  worker = null;
  try { (await w)?.terminate(); } catch { /* worker sudah mati */ }
}

/**
 * Satu worker tesseract (ind + eng, LSTM). Semua aset dari asal sendiri:
 * `corePath` WAJIB diisi, karena tanpa itu tesseract.js memuat core dari CDN.
 * `cacheMethod: 'none'` supaya data bahasa tidak disimpan ke IndexedDB.
 */
function getWorker(): Promise<TWorker> {
  worker ??= (async () => {
    const T = await import('tesseract.js');
    return guarded(T.createWorker(['ind', 'eng'], T.OEM.LSTM_ONLY, {
      workerPath: asset('tesseract/worker.min.js'),
      corePath: asset('tesseract/core/'),
      langPath: asset('tesseract/lang'),
      gzip: true,
      cacheMethod: 'none',
      workerBlobURL: false,
      errorHandler: (e: unknown) => workerError?.(e instanceof Error ? e : new Error(String(e))),
    }), INIT_TIMEOUT, 'Memuat OCR');
  })().catch((e) => { worker = null; throw e; });
  return worker;
}

/** Abu-abu + regangan kontras ringan; membantu tesseract pada foto HP yang redup. */
export function prepareForOcr(src: AnyCanvas): AnyCanvas {
  const c = makeCanvas(src.width, src.height);
  const x = ctx2d(c);
  x.drawImage(src as CanvasImageSource, 0, 0);
  const id = x.getImageData(0, 0, c.width, c.height), d = id.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) { const g = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0; d[i] = g; hist[g]++; }
  const n = d.length / 4;
  let lo = 0, hi = 255, acc = 0;
  for (; lo < 255; lo++) { acc += hist[lo]; if (acc > n * 0.01) break; }
  acc = 0;
  for (; hi > 0; hi--) { acc += hist[hi]; if (acc > n * 0.01) break; }
  const k = 255 / Math.max(1, hi - lo);
  for (let i = 0; i < d.length; i += 4) { const v = Math.max(0, Math.min(255, (d[i] - lo) * k)); d[i] = d[i + 1] = d[i + 2] = v; }
  x.putImageData(id, 0, 0);
  return c;
}

/** OCR satu halaman (antrian berurutan supaya HP tidak kehabisan memori). */
export function recognize(page: AnyCanvas): Promise<OcrPage> {
  const job = queue.then(async () => {
    const t0 = performance.now();
    const img = prepareForOcr(page);
    const input = 'convertToBlob' in img ? await img.convertToBlob({ type: 'image/png' }) : img;
    // Satu kali percobaan ulang dengan worker baru jika worker macet atau crash (misalnya kehabisan memori).
    const attempt = async () => {
      const w = await getWorker();
      return guarded(w.recognize(input as never, {}, { blocks: true, text: false }), JOB_TIMEOUT, 'Membaca tulisan');
    };
    let data;
    try { ({ data } = await attempt()); }
    catch { await resetWorker(); ({ data } = await attempt()); }
    const lines: OcrLine[] = [];
    for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) {
      lines.push({
        text: l.text.replace(/\s+/g, ' ').trim(),
        conf: l.confidence,
        bbox: l.bbox,
        words: l.words.map((wd) => ({ text: wd.text, conf: wd.confidence, bbox: wd.bbox })),
      });
    }
    return { width: page.width, height: page.height, lines: lines.filter((l) => l.text), ms: performance.now() - t0 };
  });
  queue = job.catch(() => {});
  return job;
}

/** Memuat worker dan data bahasa lebih awal (tanpa data pengguna). */
export function warmupOcr() { getWorker().catch(() => {}); }
