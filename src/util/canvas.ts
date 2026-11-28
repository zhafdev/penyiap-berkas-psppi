import type { CropScale } from '../photo/pipeline';
import type { Img, Rect } from '../photo/types';

/** Canvas yang bekerja di thread utama maupun Web Worker. */
export type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;
export type Ctx2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export function makeCanvas(w: number, h: number): AnyCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function ctx2d(c: AnyCanvas): Ctx2D {
  const x = c.getContext('2d', { willReadFrequently: true }) as Ctx2D | null;
  if (!x) throw new Error('Canvas 2D tidak tersedia di peramban ini');
  return x;
}

export function readImg(c: AnyCanvas): Img {
  const id = ctx2d(c).getImageData(0, 0, c.width, c.height);
  return { width: id.width, height: id.height, data: id.data };
}

export function imgToCanvas(img: Img): AnyCanvas {
  const c = makeCanvas(img.width, img.height);
  ctx2d(c).putImageData(new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, img.width, img.height), 0, 0);
  return c;
}

export async function canvasToBlob(c: AnyCanvas, type: string, quality?: number): Promise<Blob> {
  if ('convertToBlob' in c) return c.convertToBlob({ type, quality });
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Gagal membuat file gambar'))), type, quality));
}

export async function blobToImg(b: Blob): Promise<Img> {
  const bmp = await createImageBitmap(b);
  const c = makeCanvas(bmp.width, bmp.height);
  ctx2d(c).drawImage(bmp, 0, 0);
  bmp.close();
  return readImg(c);
}

/** Menggambar bitmap ke canvas kerja dengan sisi terpanjang ≤ maxSide. */
export function toWorkingCanvas(src: CanvasImageSource & { width: number; height: number }, maxSide: number): AnyCanvas {
  const k = Math.min(1, maxSide / Math.max(src.width, src.height));
  const c = makeCanvas(Math.round(src.width * k), Math.round(src.height * k));
  const x = ctx2d(c);
  x.imageSmoothingQuality = 'high';
  x.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** Potong-dan-skala dengan drawImage; area di luar sumber menjadi putih. */
export function canvasCropScale(source: AnyCanvas): CropScale {
  return (r: Rect, outW: number, outH: number) => {
    const c = makeCanvas(outW, outH);
    const x = ctx2d(c);
    x.fillStyle = '#ffffff';
    x.fillRect(0, 0, outW, outH);
    x.imageSmoothingQuality = 'high';
    x.drawImage(source, r.x, r.y, r.w, r.h, 0, 0, outW, outH);
    return readImg(c);
  };
}
