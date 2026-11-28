import { item, type CheckItem } from '../core/result';
import type { FitResult } from './fit';
import type { DocKind, DocRules } from './plan';

export const fmtBytes = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(2).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export interface DocOutcome {
  /** Byte keluaran. */
  bytes: number;
  pages: number;
  /** PDF asli dipakai apa adanya. */
  passthrough: boolean;
  /** Ukuran semua file masukan. */
  inputBytes: number;
  inputDesc: string;
  fit: FitResult | null;
}

/** Butir pemeriksaan otomatis untuk satu dokumen hasil konversi. */
export function docChecks(kind: DocKind, o: DocOutcome, D: DocRules): CheckItem[] {
  const it = D.items[kind];
  const out: CheckItem[] = [];
  const how = o.passthrough ? 'PDF asli dipakai apa adanya karena sudah sesuai.'
    : o.fit && o.inputDesc.startsWith('PDF') ? 'PDF dirender ulang lalu dikompres.'
    : 'Diubah menjadi PDF' + (o.pages > 1 ? ', halaman digabung sesuai urutan.' : '.');
  out.push(item('format', 'lolos', `${it.targetFormat.toUpperCase()}, ${o.pages} halaman`, `Dari ${o.inputDesc}. ${how}`));

  const limit = fmtBytes(it.maxBytes);
  if (o.bytes <= it.maxBytes) {
    out.push(item('ukuran', 'lolos', `Ukuran ${fmtBytes(o.bytes)} (batas ${limit})`,
      o.passthrough ? undefined : `Sebelumnya ${fmtBytes(o.inputBytes)}.`));
  } else {
    out.push(item('ukuran', 'perbaiki', `Ukuran ${fmtBytes(o.bytes)}, melebihi batas ${limit}`,
      'Alat tidak menurunkan resolusi lebih jauh karena tulisan bisa tidak terbaca.',
      o.pages > 1 ? 'Hapus halaman yang tidak perlu, potong area kosong di tepi, atau pindai ulang dengan resolusi 150–200 dpi.'
        : 'Potong area kosong di tepi dokumen, atau pindai ulang dengan resolusi 150–200 dpi.'));
  }

  if (o.fit) {
    const minDpi = Math.min(...o.fit.pages.map((p) => p.dpi));
    const dpiTxt = `${Math.round(minDpi)} dpi`;
    if (minDpi + 0.5 >= D.minDpi) out.push(item('resolusi', 'lolos', `Resolusi cukup untuk dibaca (${dpiTxt})`,
      `Kualitas JPEG ${o.fit.attempt.q.toFixed(2)}, ${o.fit.tries} percobaan.`));
    else out.push(item('resolusi', 'perhatikan', `Resolusi rendah (${dpiTxt}); tulisan mungkin sulit dibaca`,
      `Disarankan minimal ${D.minDpi} dpi. Berkas asli memang beresolusi rendah; alat tidak memperbesarnya.`,
      'Pindai ulang minimal 150 dpi, atau foto ulang lebih dekat dengan cahaya terang dan dokumen memenuhi bingkai.'));
  }
  return out;
}
