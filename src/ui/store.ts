import type { CheckItem } from '../core/result';

/**
 * Status seluruh halaman, hanya di memori. (Penyimpanan ke perangkat hanya lewat persist.ts,
 * dan hanya jika pengguna mencentang "Ingat isian di perangkat ini".)
 * Tiap bagian melaporkan butir otomatis, isian wajib, dan centang manualnya.
 */
export interface Section {
  /** Nama bagian untuk rincian ringkasan, misalnya "Ijazah S1". */
  title: string;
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
  set(id: string, s: Partial<Section> & { anchor: string; title: string }) {
    const prev = sections.get(id) ?? { title: s.title, anchor: s.anchor, items: [], missing: [], manual: [] };
    sections.set(id, { ...prev, ...s });
    listeners.forEach((l) => l());
  },
  get: (id: string) => sections.get(id),
  all: () => [...sections.values()],
  subscribe(l: Listener) { listeners.add(l); return () => listeners.delete(l); },
  clear() { sections.clear(); listeners.forEach((l) => l()); },
};

export interface Issue {
  title: string;
  anchor: string;
  perbaiki: CheckItem[];
  missing: string[];
  openManual: string[];
}

export interface Tally {
  perbaiki: number;
  belum: number;
  /** Centang manual yang belum dicentang. */
  cek: number;
  cekTotal: number;
  /** "Siap unggah sesuai panduan": tidak ada Perbaiki, semua wajib terisi, semua centang manual dicentang. */
  ready: boolean;
  firstAnchor: string | null;
  issues: Issue[];
}

/** Menghitung ringkasan dari daftar bagian (urutan = urutan halaman). Murni, untuk diuji. */
export function tallyOf(list: Section[]): Tally {
  let perbaiki = 0, belum = 0, cek = 0, cekTotal = 0;
  const issues: Issue[] = [];
  for (const s of list) {
    const p = s.items.filter((i) => i.status === 'perbaiki');
    const open = s.manual.filter((m) => !m.done).map((m) => m.label);
    perbaiki += p.length; belum += s.missing.length; cek += open.length; cekTotal += s.manual.length;
    if (p.length || s.missing.length || open.length) issues.push({ title: s.title, anchor: s.anchor, perbaiki: p, missing: s.missing, openManual: open });
  }
  return { perbaiki, belum, cek, cekTotal, ready: !perbaiki && !belum && !cek && list.length > 0, firstAnchor: issues[0]?.anchor ?? null, issues };
}

export const tally = () => tallyOf(store.all());
