import { fileName } from '../core/naming';
import { saveBlob, toast } from './dom';

/** Berkas hasil yang siap diunduh, hanya di memori. Dipakai tombol "Unduh semua". */
interface Output { base: string; ext: string; blob: Blob; order: number }

const outputs = new Map<string, Output>();
const listeners = new Set<() => void>();
let owner = '';

export const out = {
  set(key: string, o: Output | null) {
    if (o) outputs.set(key, o); else outputs.delete(key);
    listeners.forEach((l) => l());
  },
  /** Nama pemilik (dari biodata) untuk nama file. */
  setOwner(name: string) { owner = name; listeners.forEach((l) => l()); },
  name: (key: string) => { const o = outputs.get(key); return o ? fileName(o.base, owner, o.ext) : ''; },
  count: () => outputs.size,
  subscribe(l: () => void) { listeners.add(l); return () => listeners.delete(l); },
  download(key: string) {
    const o = outputs.get(key);
    if (o) { saveBlob(fileName(o.base, owner, o.ext), o.blob); toast('Berkas diunduh'); }
  },
  async downloadAll() {
    if (!outputs.size) return;
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    // PDF dan JPG sudah terkompresi: simpan tanpa kompresi ulang supaya cepat.
    for (const o of [...outputs.values()].sort((a, b) => a.order - b.order)) zip.file(fileName(o.base, owner, o.ext), o.blob, { compression: 'STORE' });
    const blob = await zip.generateAsync({ type: 'blob' });
    saveBlob(fileName('berkas_pelantikan', owner, 'zip'), blob);
    toast('Semua berkas diunduh');
  },
};
