import type { FitResult } from './fit';
import type { DocKind } from './plan';
import type { PageJob } from './render';
import type { DocMsg } from './worker';

type Progress = (n: number, total: number) => void;

/** Konversi dokumen di Web Worker (OffscreenCanvas), dengan cadangan di thread utama. */
export class DocEngine {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, { res: (r: FitResult) => void; rej: (e: Error) => void; progress?: Progress }>();

  constructor() {
    if (typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined') return;
    try {
      this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (ev) => {
        const { id, ok, result, error, progress } = ev.data;
        const p = this.pending.get(id);
        if (!p) return;
        if (progress) { p.progress?.(progress.n, progress.total); return; }
        this.pending.delete(id);
        if (ok) p.res(result); else p.rej(new Error(error));
      };
      this.worker.onerror = () => {
        this.worker?.terminate();
        this.worker = null;
        for (const p of this.pending.values()) p.rej(new Error('Worker gagal; coba lagi'));
        this.pending.clear();
      };
    } catch {
      this.worker = null;
    }
  }

  async convert(kind: DocKind, pages: PageJob[], progress?: Progress): Promise<FitResult> {
    if (!this.worker) {
      const { convertDoc } = await import('./job');
      return convertDoc(kind, pages, progress);
    }
    const id = ++this.seq;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej, progress });
      const msg: DocMsg = { id, kind, pages };
      this.worker!.postMessage(msg);
    });
  }
}
