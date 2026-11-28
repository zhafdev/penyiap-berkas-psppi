import type * as FaceApiNS from '@vladmandic/face-api';
import type { PhotoRules } from '../rules';
import { ctx2d, toWorkingCanvas, type AnyCanvas } from '../util/canvas';
import type { Face } from './types';

type FaceApi = typeof FaceApiNS;
let loading: Promise<FaceApi> | null = null;
export let backendName = '';

/**
 * Memuat face-api dan model dari aset sendiri (`modelBase`, URL absolut).
 * Di Web Worker tidak ada DOM, jadi lingkungan face-api diisi dengan OffscreenCanvas.
 */
export function loadDetector(modelBase: string): Promise<FaceApi> {
  if (!loading) loading = (async () => {
    const faceapi = await import('@vladmandic/face-api');
    if (typeof document === 'undefined') {
      const nope = () => { throw new Error('Tidak tersedia di worker'); };
      class Dummy {}
      faceapi.env.setEnv({
        Canvas: OffscreenCanvas as never,
        CanvasRenderingContext2D: OffscreenCanvasRenderingContext2D as never,
        Image: Dummy as never,
        ImageData,
        Video: Dummy as never,
        createCanvasElement: () => new OffscreenCanvas(1, 1) as never,
        createImageElement: nope as never,
        createVideoElement: nope as never,
        fetch: self.fetch.bind(self),
        readFile: nope as never,
      });
    }
    // Tipe tf dari face-api tidak memuat API backend, padahal fungsinya ada.
    const tf = faceapi.tf as unknown as { setBackend(b: string): Promise<boolean>; ready(): Promise<void>; getBackend(): string };
    try {
      if (!(await tf.setBackend('webgl'))) throw new Error('webgl');
    } catch {
      await tf.setBackend('cpu');
    }
    await tf.ready();
    backendName = tf.getBackend();
    const base = modelBase.replace(/\/?$/, '/');
    await faceapi.nets.tinyFaceDetector.loadFromUri(base);
    return faceapi;
  })().catch((e) => { loading = null; throw e; });
  return loading;
}

/** Deteksi wajah pada canvas kerja. Kotak dikembalikan dalam koordinat canvas itu, terbesar dulu. */
export async function detectFaces(c: AnyCanvas, R: PhotoRules, modelBase: string): Promise<Face[]> {
  const faceapi = await loadDetector(modelBase);
  const small = toWorkingCanvas(c, R.detector.maxSide);
  const k = c.width / small.width;
  const id = ctx2d(small).getImageData(0, 0, small.width, small.height);
  const t = faceapi.tf.browser.fromPixels(id);
  try {
    const dets = await faceapi.detectAllFaces(t as never,
      new faceapi.TinyFaceDetectorOptions({ inputSize: R.detector.inputSize, scoreThreshold: R.detector.scoreThreshold }));
    return dets
      .map((d) => ({ box: { x: d.box.x * k, y: d.box.y * k, w: d.box.width * k, h: d.box.height * k }, score: d.score }))
      .sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h);
  } finally {
    t.dispose();
  }
}
