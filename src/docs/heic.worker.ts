/// <reference lib="webworker" />
// Dekoder HEIC/HEIF (foto iPhone) dengan libheif (wasm, ikut di-bundle; tanpa CDN).
// Dijalankan di worker tersendiri: libheif memakai `new Function` (embind), sedangkan CSP halaman
// melarang eval. CSP lewat tag meta tidak berlaku untuk worker yang dimuat dari asal sendiri.
// @ts-expect-error modul tanpa deklarasi tipe
import factory from 'libheif-js/libheif-wasm/libheif-bundle.mjs';

interface HeifImage { get_width(): number; get_height(): number; display(d: { data: Uint8ClampedArray; width: number; height: number }, cb: (r: unknown) => void): void; free?(): void }
interface Libheif { HeifDecoder: new () => { decode(b: Uint8Array): HeifImage[] } }

let lib: Promise<Libheif> | null = null;
const load = () => (lib ??= Promise.resolve(factory() as Libheif | Promise<Libheif>).then(async (m) => {
  // Beberapa versi emscripten baru siap setelah onRuntimeInitialized.
  if (!m.HeifDecoder && 'ready' in (m as object)) await (m as unknown as { ready: Promise<unknown> }).ready;
  return m;
}));

self.onmessage = async (ev: MessageEvent<{ id: number; buf: ArrayBuffer }>) => {
  const { id, buf } = ev.data;
  try {
    const m = await load();
    const imgs = new m.HeifDecoder().decode(new Uint8Array(buf));
    if (!imgs.length) throw new Error('Tidak ada gambar di file HEIC');
    const im = imgs[0];
    const width = im.get_width(), height = im.get_height();
    const data = new Uint8ClampedArray(width * height * 4);
    await new Promise<void>((res, rej) => im.display({ data, width, height }, (r) => (r ? res() : rej(new Error('Gagal mendekode HEIC')))));
    imgs.forEach((i) => i.free?.());
    self.postMessage({ id, ok: true, width, height, data }, [data.buffer]);
  } catch (e) {
    self.postMessage({ id, ok: false, error: e instanceof Error ? e.message : String(e) });
  }
};
