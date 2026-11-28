import { rules } from '../rules';
import type { PageJob } from './render';

const D = rules.documents;

export interface LoadedFile {
  name: string;
  type: 'pdf' | 'gambar' | 'heic';
  bytes: number;
  pages: PageJob[];
  /** Byte PDF asli (dipakai apa adanya jika sudah memenuhi aturan). */
  originalPdf?: Uint8Array;
}

const asset = (p: string) => new URL(`${import.meta.env.BASE_URL}${p}`, document.baseURI).href;

async function head(file: File, n: number) { return new Uint8Array(await file.slice(0, n).arrayBuffer()); }

export async function sniff(file: File): Promise<LoadedFile['type'] | 'lain'> {
  const b = await head(file, 16);
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'pdf'; // %PDF
  const brand = String.fromCharCode(...b.slice(4, 12));
  if (/^ftyp(heic|heix|hevc|heim|heis|hevm|mif1|msf1)/.test(brand)) return 'heic';
  if (/^image\//.test(file.type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(file.name)) return 'gambar';
  return 'lain';
}

/** Membatasi memori: sisi panjang bitmap tidak lebih dari renderMaxPx. */
async function capBitmap(bmp: ImageBitmap): Promise<ImageBitmap> {
  const max = D.compression.renderMaxPx, long = Math.max(bmp.width, bmp.height);
  if (long <= max) return bmp;
  const k = max / long;
  const out = await createImageBitmap(bmp, { resizeWidth: Math.round(bmp.width * k), resizeHeight: Math.round(bmp.height * k), resizeQuality: 'high' });
  bmp.close();
  return out;
}

let heicWorker: Worker | null = null;
let heicSeq = 0;
async function decodeHeic(file: File): Promise<ImageBitmap> {
  // Safari mendekode HEIC sendiri; peramban lain memakai libheif di worker.
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* lanjut ke libheif */ }
  heicWorker ??= new Worker(new URL('./heic.worker.ts', import.meta.url), { type: 'module' });
  const id = ++heicSeq;
  const buf = await file.arrayBuffer();
  const r = await new Promise<{ ok: boolean; width: number; height: number; data: Uint8ClampedArray; error?: string }>((res) => {
    const on = (ev: MessageEvent) => { if (ev.data.id === id) { heicWorker!.removeEventListener('message', on); res(ev.data); } };
    heicWorker!.addEventListener('message', on);
    heicWorker!.postMessage({ id, buf }, [buf]);
  });
  if (!r.ok) throw new Error(`File HEIC tidak bisa dibuka (${r.error}). Ubah dulu ke JPG lalu masukkan lagi.`);
  return createImageBitmap(new ImageData(r.data as Uint8ClampedArray<ArrayBuffer>, r.width, r.height));
}

let pdfWorker: import('pdfjs-dist').PDFWorker | null = null;

/** Membuka PDF dengan pdf.js (worker dan data font/CMap/wasm di-self-host). */
export async function openPdf(data: Uint8Array) {
  const pdfjs = await import('pdfjs-dist');
  if (!pdfWorker) {
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
    // Satu worker pdf.js dipakai bersama untuk semua dokumen (menghemat ~0,7 detik per PDF).
    pdfWorker = new pdfjs.PDFWorker();
  }
  return pdfjs.getDocument({
    data,
    worker: pdfWorker,
    cMapUrl: asset('pdfjs/cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: asset('pdfjs/standard_fonts/'),
    wasmUrl: asset('pdfjs/wasm/'),
    iccUrl: asset('pdfjs/iccs/'),
    enableXfa: false,
  });
}

async function loadPdf(file: File): Promise<LoadedFile> {
  const data = new Uint8Array(await file.arrayBuffer());
  const task = await openPdf(data.slice());
  const doc = await task.promise;
  const pages: PageJob[] = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });
      const inches = Math.max(vp1.width, vp1.height) / 72;
      // Render pada target dpi (dibatasi renderMaxPx), cukup untuk kompresi dan OCR.
      const longPx = Math.min(D.compression.renderMaxPx, D.targetDpi * inches);
      const vp = page.getViewport({ scale: longPx / Math.max(vp1.width, vp1.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, viewport: vp }).promise;
      pages.push({ bitmap: await createImageBitmap(canvas), rotation: 0, crop: null, inches });
      page.cleanup();
      canvas.width = canvas.height = 0;
    }
  } finally {
    await task.destroy();
  }
  return { name: file.name, type: 'pdf', bytes: file.size, pages, originalPdf: data };
}

export class UnsupportedFileError extends Error {}

export async function loadFile(file: File): Promise<LoadedFile> {
  const t = await sniff(file);
  if (t === 'pdf') return loadPdf(file);
  if (t === 'heic') return { name: file.name, type: 'heic', bytes: file.size, pages: [{ bitmap: await capBitmap(await decodeHeic(file)), rotation: 0, crop: null, inches: null }] };
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { name: file.name, type: 'gambar', bytes: file.size, pages: [{ bitmap: await capBitmap(bmp), rotation: 0, crop: null, inches: null }] };
  } catch {
    throw new UnsupportedFileError(`"${file.name}" tidak bisa dibuka. Pakai PDF, JPG, PNG, WEBP, atau HEIC.`);
  }
}
