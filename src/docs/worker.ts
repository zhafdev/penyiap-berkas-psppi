/// <reference lib="webworker" />
import { convertDoc } from './job';
import type { DocKind } from './plan';
import type { PageJob } from './render';

export interface DocMsg { id: number; kind: DocKind; pages: PageJob[] }

self.onmessage = async (ev: MessageEvent<DocMsg>) => {
  const { id, kind, pages } = ev.data;
  try {
    const result = await convertDoc(kind, pages, (n, total) => self.postMessage({ id, progress: { n, total } }));
    self.postMessage({ id, ok: true, result }, [result.pdf.buffer]);
  } catch (e) {
    self.postMessage({ id, ok: false, error: e instanceof Error ? e.message : String(e) });
  }
};
