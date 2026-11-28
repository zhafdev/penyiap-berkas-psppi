import type { Rect } from '../photo/types';
import { canvasToBlob, ctx2d, makeCanvas, type AnyCanvas } from '../util/canvas';

export type Rotation = 0 | 90 | 180 | 270;

/** Halaman yang siap dikompres: gambar sumber plus rotasi dan potongan (dinormalisasi 0–1, setelah rotasi). */
export interface PageJob {
  bitmap: ImageBitmap;
  rotation: Rotation;
  crop: Rect | null;
  /** Sisi panjang fisik (inci) jika diketahui dari PDF. */
  inches: number | null;
}

/** Ukuran halaman setelah rotasi dan potong, px sumber. */
export function orientedSize(p: Pick<PageJob, 'bitmap' | 'rotation' | 'crop'>): { w: number; h: number } {
  const swap = p.rotation === 90 || p.rotation === 270;
  const w = swap ? p.bitmap.height : p.bitmap.width, h = swap ? p.bitmap.width : p.bitmap.height;
  return p.crop ? { w: Math.max(1, Math.round(w * p.crop.w)), h: Math.max(1, Math.round(h * p.crop.h)) } : { w, h };
}

/** Menggambar halaman (rotasi → potong → skala ke sisi panjang `longSide`) di atas latar putih. */
export function renderPage(p: PageJob, longSide: number): AnyCanvas {
  const full = orientedSize({ ...p, crop: null });
  const o = orientedSize(p);
  const k = longSide / Math.max(o.w, o.h);
  const W = Math.max(1, Math.round(o.w * k)), H = Math.max(1, Math.round(o.h * k));
  const c = makeCanvas(W, H);
  const x = ctx2d(c);
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, W, H);
  x.imageSmoothingQuality = 'high';
  // Koordinat: geser supaya pojok potongan berada di (0,0), lalu skala, lalu putar sumber.
  const cx = p.crop ? p.crop.x * full.w : 0, cy = p.crop ? p.crop.y * full.h : 0;
  x.scale(k, k);
  x.translate(-cx, -cy);
  x.translate(full.w / 2, full.h / 2);
  x.rotate((p.rotation * Math.PI) / 180);
  x.drawImage(p.bitmap, -p.bitmap.width / 2, -p.bitmap.height / 2);
  return c;
}

export async function encodeJpeg(c: AnyCanvas, q: number): Promise<Uint8Array> {
  const b = await canvasToBlob(c, 'image/jpeg', q);
  return new Uint8Array(await b.arrayBuffer());
}
