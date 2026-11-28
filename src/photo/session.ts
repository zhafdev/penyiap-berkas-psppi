import type { CheckItem } from '../core/result';
import type { PhotoRules } from '../rules';
import { blobToImg, canvasCropScale, canvasToBlob, imgToCanvas, readImg, toWorkingCanvas, type AnyCanvas } from '../util/canvas';
import { noFaceChecks, photoChecks } from './checks';
import { backendName, detectFaces } from './detect';
import { exportJpeg, pixelAudit, prepare, type Geometry, type Measures } from './pipeline';
import type { Face, Img } from './types';

export interface PhotoResult {
  items: CheckItem[];
  /** Null jika wajah tidak terdeteksi. */
  blob: Blob | null;
  geo: Geometry | null;
  measures: Measures | null;
  exported: { bytes: number; quality: number; whiteAfter: number } | null;
  faces: Face[];
  srcW: number;
  srcH: number;
  timings: { detectMs: number; prepareMs: number; exportMs: number; totalMs: number };
  backend: string;
  /** Hanya di mode uji: piksel di luar latar yang berubah (lihat pixelAudit). */
  audit?: { changed: number; total: number };
}

const now = () => performance.now();

/**
 * Satu sesi foto: menyimpan gambar kerja dan hasil deteksi supaya "proses ulang"
 * dengan toleransi lain tidak perlu mendeteksi ulang. Berjalan di worker atau thread utama.
 */
export class PhotoSession {
  private canvas: AnyCanvas | null = null;
  private img: Img | null = null;
  private faces: Face[] = [];
  private orig = { w: 0, h: 0 };
  private detectMs = 0;

  constructor(private R: PhotoRules, private modelBase: string) {}

  async load(bmp: ImageBitmap): Promise<void> {
    this.orig = { w: bmp.width, h: bmp.height };
    this.canvas = toWorkingCanvas(bmp, this.R.workingMaxSide);
    bmp.close();
    this.img = readImg(this.canvas);
    const t0 = now();
    this.faces = await detectFaces(this.canvas, this.R, this.modelBase);
    this.detectMs = now() - t0;
  }

  async run(tol: number, audit = false): Promise<PhotoResult> {
    if (!this.canvas || !this.img) throw new Error('Belum ada foto');
    const t0 = now();
    // `prepare` mengubah gambar hasil, bukan sumber, tetapi salinan menjaga sumber tetap utuh antar-proses ulang.
    const src: Img = { width: this.img.width, height: this.img.height, data: this.img.data.slice() };
    const p = prepare(src, this.faces, this.orig.w, this.orig.h, tol, this.R, canvasCropScale(this.canvas));
    const t1 = now();
    const base = { faces: this.faces, srcW: this.img.width, srcH: this.img.height, backend: backendName };
    if (!p) {
      return { ...base, items: noFaceChecks(), blob: null, geo: null, measures: null, exported: null,
        timings: { detectMs: this.detectMs, prepareMs: t1 - t0, exportMs: 0, totalMs: this.detectMs + t1 - t0 } };
    }
    const e = await exportJpeg(p, this.R, (img, q) => canvasToBlob(imgToCanvas(img), this.R.format, q), blobToImg);
    const t2 = now();
    // Audit di luar pengukuran waktu (hanya mode uji).
    const auditRes = audit ? pixelAudit(p.out, p.mask, canvasCropScale(this.canvas)(p.geo.crop, p.geo.outW, p.geo.outH)) : undefined;
    return {
      ...base,
      items: photoChecks(p.m, e, this.R),
      blob: e.blob,
      geo: p.geo,
      measures: p.m,
      exported: { bytes: e.bytes, quality: e.quality, whiteAfter: e.whiteAfter },
      timings: { detectMs: this.detectMs, prepareMs: t1 - t0, exportMs: t2 - t1, totalMs: this.detectMs + (t2 - t0) },
      audit: auditRes,
    };
  }
}
