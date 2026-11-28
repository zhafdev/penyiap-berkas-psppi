import { rules } from '../rules';
import type { PhotoMsg } from './worker';
import { PhotoSession, type PhotoResult } from './session';

/** URL absolut model di aset sendiri (bukan CDN). */
export const modelBase = () => new URL(`${import.meta.env.BASE_URL}models/face/`, document.baseURI).href;

/** Mesin foto: memakai Web Worker jika peramban mendukung OffscreenCanvas, selain itu thread utama. */
export class PhotoEngine {
  private worker: Worker | null = null;
  private local: PhotoSession | null = null;
  private seq = 0;
  private pending = new Map<number, { res: (r: PhotoResult) => void; rej: (e: Error) => void }>();
  mode: 'worker' | 'utama' = 'utama';

  constructor() {
    if (typeof OffscreenCanvas !== 'undefined' && typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = (ev) => {
          const { id, ok, result, error } = ev.data;
          const p = this.pending.get(id);
          if (!p) return;
          this.pending.delete(id);
          if (ok) p.res(result); else p.rej(new Error(error));
        };
        this.worker.onerror = () => this.fallback();
        this.mode = 'worker';
      } catch {
        this.worker = null;
      }
    }
  }

  private fallback() {
    this.worker?.terminate();
    this.worker = null;
    this.mode = 'utama';
    for (const p of this.pending.values()) p.rej(new Error('Worker gagal; coba lagi'));
    this.pending.clear();
  }

  private post(msg: PhotoMsg, transfer: Transferable[] = []): Promise<PhotoResult> {
    // `warmup` menjawab dengan result null; pemanggilnya mengabaikan hasil.
    return new Promise((res, rej) => {
      this.pending.set(msg.id, { res, rej });
      this.worker!.postMessage(msg, transfer);
    });
  }

  /** Memanaskan model di latar belakang (tanpa data pengguna). Kegagalan diabaikan. */
  warmup(): void {
    const id = ++this.seq;
    if (this.worker) { this.post({ type: 'warmup', id, modelBase: modelBase() }).catch(() => {}); return; }
    import('./detect').then((d) => d.warmup(modelBase(), rules.photo)).catch(() => {});
  }

  /** Mendekode file (rotasi EXIF diterapkan) lalu memproses. */
  /** `audit` hanya untuk mode uji: menghitung piksel di luar latar yang berubah. */
  async process(bitmap: ImageBitmap, tol: number, audit = false): Promise<PhotoResult> {
    const id = ++this.seq;
    if (this.worker) return this.post({ type: 'load', id, bitmap, tol, modelBase: modelBase(), audit }, [bitmap]);
    this.local = new PhotoSession(rules.photo, modelBase());
    await this.local.load(bitmap);
    return this.local.run(tol, audit);
  }

  async rerun(tol: number): Promise<PhotoResult> {
    const id = ++this.seq;
    if (this.worker) return this.post({ type: 'rerun', id, tol });
    if (!this.local) throw new Error('Belum ada foto');
    return this.local.run(tol);
  }
}

export class UnsupportedImageError extends Error {}

/** Dekode file gambar dengan orientasi EXIF. HEIC/HEIF menyusul (tahap 3). */
export async function decodeImage(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    const heic = /\.(heic|heif)$/i.test(file.name) || /heic|heif/i.test(file.type);
    throw new UnsupportedImageError(heic
      ? 'Foto HEIC/HEIF dari iPhone belum bisa dibuka di peramban ini. Ubah dulu ke JPG (misalnya lewat Bagikan → Simpan sebagai JPEG), lalu masukkan lagi.'
      : 'File ini tidak bisa dibuka sebagai gambar. Pakai JPG, PNG, atau WEBP.');
  }
}
