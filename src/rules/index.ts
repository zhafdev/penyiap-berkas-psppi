import raw from './rules.json';

/** Semua ambang aplikasi. Ubah nilainya di rules.json, bukan di kode. */
export type Rules = typeof raw;
export type PhotoRules = Rules['photo'];

/** Memeriksa konsistensi rules.json supaya salah ketik admin ketahuan saat build/tes. */
export function validateRules(r: Rules): string[] {
  const err: string[] = [];
  const p = r.photo;
  if (!r.version) err.push('version kosong');
  if (!(p.face.min < p.face.target && p.face.target < p.face.max)) err.push('photo.face: harus min < target < max');
  if (p.face.min <= 0 || p.face.max >= 1) err.push('photo.face: nilai harus di antara 0 dan 1');
  if (p.output.w * p.aspect.h !== p.output.h * p.aspect.w) err.push('photo.output tidak sesuai photo.aspect');
  if (p.maxBytes <= 0) err.push('photo.maxBytes harus > 0');
  const b = p.background;
  if (!(b.toleranceMin <= b.tolerance && b.tolerance <= b.toleranceMax)) err.push('photo.background.tolerance di luar rentang');
  if (b.whitePass <= 0 || b.whitePass > 1) err.push('photo.background.whitePass harus 0–1');
  if (!/^#[0-9A-F]{6}$/i.test(b.hex)) err.push('photo.background.hex bukan kode warna');
  if (!(p.jpeg.qMin < p.jpeg.qStart && p.jpeg.qStart <= 1 && p.jpeg.qStep > 0)) err.push('photo.jpeg tidak konsisten');
  if (p.face.anchorInHead <= 0 || p.face.anchorInHead >= 1.5) err.push('photo.face.anchorInHead tidak wajar');
  for (const [k, d] of Object.entries(r.documents.items)) {
    if (d.maxBytes <= 0) err.push(`documents.items.${k}.maxBytes harus > 0`);
    if (!d.formats.includes(d.targetFormat)) err.push(`documents.items.${k}: targetFormat tidak ada di formats`);
  }
  const srcIds = new Set(r.sources.map((s) => s.id));
  const walk = (o: unknown, path: string) => {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (k === 'source' && typeof v === 'string' && !srcIds.has(v)) err.push(`${path}.source "${v}" tidak ada di sources`);
      walk(v, `${path}.${k}`);
    }
  };
  walk(r, 'rules');
  return err;
}

export const rules: Rules = raw;
