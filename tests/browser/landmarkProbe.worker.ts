/// <reference lib="webworker" />
// Probe khusus pengembangan (tidak ikut build): memastikan jaringan landmark bisa berjalan di Web Worker
// dengan input tensor, tanpa perlu foto wajah sungguhan.
import { backendName, loadDetector } from '../../src/photo/detect';

self.onmessage = async (ev: MessageEvent<{ modelBase: string }>) => {
  try {
    const faceapi = await loadDetector(ev.data.modelBase);
    const tf = faceapi.tf as unknown as { randomUniform(s: number[], a: number, b: number, d: string): unknown };
    const t = tf.randomUniform([112, 112, 3], 0, 255, 'int32');
    const t0 = performance.now();
    const lm = (await faceapi.nets.faceLandmark68TinyNet.detectLandmarks(t as never)) as { positions: unknown[] };
    self.postMessage({ ok: true, points: lm.positions.length, ms: performance.now() - t0, backend: backendName });
  } catch (e) {
    self.postMessage({ ok: false, error: String(e) });
  }
};
