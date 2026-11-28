import type { CheckItem } from '../core/result';

/**
 * Status seluruh halaman, hanya di memori (tidak ada localStorage).
 * Tiap bagian melaporkan butir otomatis, isian wajib, dan centang manualnya.
 */
export interface Section {
  /** id elemen tujuan gulir untuk "Lihat butir yang belum beres". */
  anchor: string;
  items: CheckItem[];
  /** Isian/berkas wajib yang belum ada. */
  missing: string[];
  manual: { key: string; label: string; done: boolean }[];
}

type Listener = () => void;
const sections = new Map<string, Section>();
const listeners = new Set<Listener>();

export const store = {
  set(id: string, s: Partial<Section> & { anchor: string }) {
    const prev = sections.get(id) ?? { anchor: s.anchor, items: [], missing: [], manual: [] };
    sections.set(id, { ...prev, ...s });
    listeners.forEach((l) => l());
  },
  get: (id: string) => sections.get(id),
  all: () => [...sections.values()],
  subscribe(l: Listener) { listeners.add(l); return () => listeners.delete(l); },
  clear() { sections.clear(); listeners.forEach((l) => l()); },
};

export interface Tally { perbaiki: number; belum: number; cek: number; cekTotal: number; ready: boolean; firstAnchor: string | null }

export function tally(): Tally {
  let perbaiki = 0, belum = 0, cek = 0, cekTotal = 0;
  let firstAnchor: string | null = null;
  for (const s of sections.values()) {
    const p = s.items.filter((i) => i.status === 'perbaiki').length;
    const open = s.manual.filter((m) => !m.done).length;
    perbaiki += p; belum += s.missing.length; cek += open; cekTotal += s.manual.length;
    if (!firstAnchor && (p || s.missing.length || open)) firstAnchor = s.anchor;
  }
  return { perbaiki, belum, cek, cekTotal, ready: !perbaiki && !belum && !cek && sections.size > 0, firstAnchor };
}
