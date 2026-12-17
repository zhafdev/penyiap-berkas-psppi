import type { DocKind } from '../docs/plan';
import type { KtpData } from '../ocr/ktpParser';
import type { OcrPage } from '../ocr/types';
import type { AnyCanvas } from '../util/canvas';

/** Pesan antarbagian halaman (hanya di memori). */
/** `ktp`: hasil baca KTP dua tahap (pass kedua per area); jika ada, dipakai menggantikan parser pass pertama. */
export interface OcrEvent { kind: DocKind; page: OcrPage | null; image: AnyCanvas | null; ktp?: KtpData }
export interface DocEvent { kind: DocKind; ready: boolean }

type Map_ = { ocr: OcrEvent; doc: DocEvent };
const ls: { [K in keyof Map_]: Set<(e: Map_[K]) => void> } = { ocr: new Set(), doc: new Set() };

export const bus = {
  on<K extends keyof Map_>(k: K, f: (e: Map_[K]) => void) { ls[k].add(f); return () => ls[k].delete(f); },
  emit<K extends keyof Map_>(k: K, e: Map_[K]) { ls[k].forEach((f) => f(e)); },
};
