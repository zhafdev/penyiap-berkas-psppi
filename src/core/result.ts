/** Status hasil pemeriksaan, sama di seluruh aplikasi. */
export type Status = 'lolos' | 'perbaiki' | 'perhatikan' | 'cek';

export const STATUS_LABEL: Record<Status, string> = {
  lolos: 'Lolos',
  perbaiki: 'Perbaiki',
  perhatikan: 'Perhatikan',
  cek: 'Cek sendiri',
};

export interface CheckItem {
  /** Kode stabil, dipakai mode uji dan tes. */
  id: string;
  status: Status;
  /** Kalimat pendek ala komentar verifikator, misalnya "Foto terlalu dekat". */
  title: string;
  /** Penjelasan apa yang terukur. */
  detail?: string;
  /** Langkah perbaikan. Wajib untuk status "perbaiki" (DR-07). */
  fix?: string;
  /** Kelompok tampilan, misalnya "Pakaian". */
  group?: string;
  /** Warna hasil sampel (hex) untuk ditampilkan seperti color picker. */
  swatches?: { label: string; hex: string }[];
}

export const item = (id: string, status: Status, title: string, detail?: string, fix?: string, extra?: Partial<CheckItem>): CheckItem =>
  ({ id, status, title, detail, fix, ...extra });
