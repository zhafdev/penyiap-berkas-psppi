import type * as FaceApiNS from '@vladmandic/face-api';
import type { PhotoRules } from '../rules';
import { ctx2d, makeCanvas, toWorkingCanvas, type AnyCanvas } from '../util/canvas';
import type { Face } from './types';

type FaceApi = typeof FaceApiNS;
let loading: Promise<FaceApi> | null = null;
export let backendName = '';

// Tipe tf dari face-api tidak memuat API backend, padahal fungsinya ada.
interface TfLite {
  setBackend(b: string): Promise<boolean>; ready(): Promise<void>; getBackend(): string;
  ones(s: number[]): unknown; add(a: unknown, b: unknown): { dataSync(): ArrayLike<number>; dispose(): void };
}
const tfOf = (faceapi: FaceApi) => faceapi.tf as unknown as TfLite;

/** Jalankan `fn`; jika gagal di WebGL, pindah ke CPU lalu ulangi sekali. */
async function withCpuFallback<T>(faceapi: FaceApi, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const tf = tfOf(faceapi);
    if (tf.getBackend() !== 'webgl') throw e;
    await tf.setBackend('cpu');
    await tf.ready();
    backendName = tf.getBackend();
    return fn();
  }
}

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
    const tf = tfOf(faceapi);
    try {
      if (!(await tf.setBackend('webgl'))) throw new Error('webgl');
      await tf.ready();
      // Uji kecil: sebagian perangkat (dan Chromium headless) punya WebGL yang gagal mengompilasi shader.
      const t = tf.add(tf.ones([2, 2]), tf.ones([2, 2]));
      const v = t.dataSync(); t.dispose();
      if (v[0] !== 2) throw new Error('webgl salah hitung');
    } catch {
      await tf.setBackend('cpu');
    }
    await tf.ready();
    backendName = tf.getBackend();
    const base = modelBase.replace(/\/?$/, '/');
    await faceapi.nets.tinyFaceDetector.loadFromUri(base);
    await faceapi.nets.faceLandmark68TinyNet.loadFromUri(base);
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
  const dets = await withCpuFallback(faceapi, async () => {
    const t = faceapi.tf.browser.fromPixels(id);
    try {
      return await faceapi
        .detectAllFaces(t as never, new faceapi.TinyFaceDetectorOptions({ inputSize: R.detector.inputSize, scoreThreshold: R.detector.scoreThreshold }))
        .withFaceLandmarks(true);
    } finally {
      t.dispose();
    }
  });
  return dets
      .map((d) => {
        const b = d.detection.box;
        return {
          box: { x: b.x * k, y: b.y * k, w: b.width * k, h: b.height * k },
          score: d.detection.score,
          landmarks: d.landmarks.positions.map((p) => ({ x: p.x * k, y: p.y * k })),
        };
      })
      .sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h);
}

let warming: Promise<void> | null = null;
/**
 * Memuat model dan menjalankan satu inferensi kosong supaya shader WebGL sudah terkompilasi
 * sebelum pengguna memilih foto. Hanya memakai aset sendiri; tidak ada data pengguna.
 */
export function warmup(modelBase: string, R: PhotoRules): Promise<void> {
  if (!warming) warming = (async () => {
    const faceapi = await loadDetector(modelBase);
    // Ukuran sama dengan pemakaian sungguhan (sisi panjang detector.maxSide, inputSize yang sama),
    // karena program WebGL dikompilasi per bentuk tensor.
    const side = R.detector.maxSide;
    const c = makeCanvas(Math.round(side * 0.75), side);
    const x = ctx2d(c);
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#d6aa8c'; x.beginPath(); x.ellipse(c.width / 2, c.height * 0.4, c.width * 0.12, c.height * 0.12, 0, 0, 7); x.fill();
    const id = ctx2d(c).getImageData(0, 0, c.width, c.height);
    await withCpuFallback(faceapi, async () => {
      const t = faceapi.tf.browser.fromPixels(id);
      const b = (faceapi.tf as unknown as { zeros(s: number[], d: string): { dispose(): void } }).zeros([112, 112, 3], 'int32');
      try {
        await faceapi.detectAllFaces(t as never, new faceapi.TinyFaceDetectorOptions({ inputSize: R.detector.inputSize, scoreThreshold: R.detector.scoreThreshold }));
        await faceapi.nets.faceLandmark68TinyNet.detectLandmarks(b as never);
      } finally { t.dispose(); b.dispose(); }
    });
  })().catch(() => { warming = null; });
  return warming;
}
