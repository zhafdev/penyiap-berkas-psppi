import type { CheckItem } from '../core/result';
import type { AttireProfile } from '../photo/checks';

/**
 * Aturan foto yang diukur di mode uji dan butir pemeriksaan yang mewakilinya.
 * Aturan wajib (latar, proporsi, bahu) dianggap terdeteksi bila Perbaiki;
 * aturan indikasi (dasi, gigi, dst.) bila Perhatikan atau Perbaiki.
 */
export const PHOTO_RULES: Record<string, { ids: string[]; flagOn: CheckItem['status'][]; label: string }> = {
  latar: { ids: ['latar'], flagOn: ['perbaiki'], label: 'Latar #FFFFFF' },
  proporsi: { ids: ['proporsi'], flagOn: ['perbaiki'], label: 'Proporsi wajah 25–30%' },
  bahu: { ids: ['bahu'], flagOn: ['perbaiki'], label: 'Bahu utuh, tidak terlalu dekat' },
  dasi: { ids: ['dasi'], flagOn: ['perhatikan', 'perbaiki'], label: 'Dasi hitam' },
  gigi: { ids: ['gigi'], flagOn: ['perhatikan', 'perbaiki'], label: 'Gigi tidak terlihat' },
  jas: { ids: ['jas', 'jas-motif'], flagOn: ['perhatikan', 'perbaiki'], label: 'Jas/blazer hitam polos' },
  kemeja: { ids: ['kemeja'], flagOn: ['perhatikan', 'perbaiki'], label: 'Kemeja putih' },
  pose: { ids: ['pose', 'hadap'], flagOn: ['perhatikan', 'perbaiki'], label: 'Kepala tegak menghadap depan' },
  warna: { ids: ['warna'], flagOn: ['perbaiki'], label: 'Foto berwarna' },
};

/** "1", "ya", "ok", "true", "sesuai" → true; "0", "tidak", "salah", "false" → false; kosong → null. */
export function parseBool(v: string | undefined): boolean | null {
  const s = (v ?? '').trim().toLowerCase();
  if (!s) return null;
  if (['1', 'ya', 'y', 'ok', 'true', 'benar', 'sesuai', 'lolos'].includes(s)) return true;
  if (['0', 'tidak', 't', 'n', 'no', 'false', 'salah', 'tidak sesuai', 'gagal'].includes(s)) return false;
  return null;
}

export interface PhotoLabel {
  file: string;
  /** aturan → sesuai (true) / tidak sesuai (false). Aturan tanpa label tidak diukur. */
  ok: Record<string, boolean>;
  profil: AttireProfile;
}

/** Label dari baris CSV `file,latar_ok,proporsi_ok,bahu_ok,dasi_ok,gigi_ok[,profil]`. */
export function labelFromRow(r: Record<string, string>): PhotoLabel | null {
  const file = r.file ?? r.nama_file ?? r.filename;
  if (!file) return null;
  const ok: Record<string, boolean> = {};
  for (const rule of Object.keys(PHOTO_RULES)) {
    const b = parseBool(r[`${rule}_ok`]);
    if (b !== null) ok[rule] = b;
  }
  const p = (r.profil ?? '').toLowerCase();
  return { file, ok, profil: (['pria', 'wanita', 'jilbab'].includes(p) ? p : 'pria') as AttireProfile };
}

/**
 * Label dari nama file bila tidak ada CSV:
 * `ok_xxx.jpg` = semua aturan wajib sesuai; `salah-latar+bahu_xxx.jpg` = latar dan bahu tidak sesuai,
 * aturan wajib lain sesuai. Awalan `pria-`, `wanita-`, atau `jilbab-` opsional di depan.
 */
export function labelFromName(name: string): PhotoLabel | null {
  const base = name.replace(/^.*[\\/]/, '').toLowerCase();
  const m = base.match(/^(?:(pria|wanita|jilbab)-)?(ok|salah-([a-z+]+))_/);
  if (!m) return null;
  const bad = m[3] ? m[3].split('+').filter((x) => x in PHOTO_RULES) : [];
  const ok: Record<string, boolean> = { latar: true, proporsi: true, bahu: true };
  for (const b of bad) ok[b] = false;
  return { file: name, ok, profil: (m[1] ?? 'pria') as AttireProfile };
}

/** Prediksi per aturan dari butir hasil pipeline: true = ditandai tidak sesuai, null = tidak dinilai. */
export function predictPhoto(items: CheckItem[], rule: string): boolean | null {
  const def = PHOTO_RULES[rule];
  const its = items.filter((i) => def.ids.includes(i.id));
  if (!its.length || its.every((i) => i.status === 'cek')) return null;
  return its.some((i) => def.flagOn.includes(i.status));
}
