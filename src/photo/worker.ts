/// <reference lib="webworker" />
import { rules } from '../rules';
import { warmup } from './detect';
import { PhotoSession } from './session';

export type PhotoMsg =
  | { type: 'load'; id: number; bitmap: ImageBitmap; tol: number; modelBase: string; audit?: boolean }
  | { type: 'rerun'; id: number; tol: number }
  | { type: 'warmup'; id: number; modelBase: string };

let session: PhotoSession | null = null;

self.onmessage = async (ev: MessageEvent<PhotoMsg>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'warmup') {
      await warmup(msg.modelBase, rules.photo);
      self.postMessage({ id: msg.id, ok: true, result: null });
      return;
    }
    if (msg.type === 'load') {
      session = new PhotoSession(rules.photo, msg.modelBase);
      await session.load(msg.bitmap);
    }
    if (!session) throw new Error('Belum ada foto');
    const result = await session.run(msg.tol, msg.type === 'load' && !!msg.audit);
    self.postMessage({ id: msg.id, ok: true, result });
  } catch (e) {
    self.postMessage({ id: msg.id, ok: false, error: e instanceof Error ? e.message : String(e) });
  }
};
