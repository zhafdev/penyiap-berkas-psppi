import { colonLike, INDENTED, matchLabel, ROW_ORDER, type Label } from './ktpLabels';
import type { BBox, OcrLine, OcrWord } from './types';

/**
 * Geometri e-KTP dari hasil OCR pass pertama: baris berlabel, kolom nilai, dan batas kanan
 * sebelum pas foto. Proporsi kartu (lebar 85,6 mm): label mulai ±3% dari tepi kiri, nilai
 * mulai ±22–30%, dan pas foto mulai ±70%. Batas kanan dihitung dari proporsi itu dan posisi
 * label, bukan dari angka piksel tetap, sehingga tetap berlaku untuk foto berukuran apa pun.
 * Kop kartu (PROVINSI/KABUPATEN) dicetak di tengah kartu, jadi jika terbaca, lebar kartu diambil darinya.
 */
export interface KtpRow {
  label: Label;
  /** null jika baris tidak terbaca di pass pertama dan posisinya diperkirakan dari jarak antarbaris. */
  line: OcrLine | null;
  /** Kotak kata label (atau perkiraannya). */
  labelBox: BBox;
  /** Kata nilai setelah label dan titik dua (pass pertama). */
  value: OcrWord[];
  /** Tepi kanan titik dua, jika terbaca. */
  colonX1: number | null;
}

export interface KtpLayout {
  rows: KtpRow[];
  byLabel: Partial<Record<Label, KtpRow>>;
  /** Tinggi baris tulisan (median kotak label). */
  lineH: number;
  /** Tepi kiri kolom nilai (median). */
  valueLeft: number;
  /** Batas kanan area nilai: sebelum pas foto. */
  rightLimit: number;
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const isColon = (t: string) => /^[:;.\-–]+$/.test(t);

/**
 * Proporsi e-KTP (terhadap lebar kartu). Tanpa kop, lebar kartu diperkirakan dari jarak label–nilai
 * dengan rasio kecil (`valueMin`) supaya perkiraannya cenderung lebih lebar: lebih baik sedikit sampah
 * di kanan (disaring kemudian) daripada memotong alamat yang panjang.
 */
const P = { label: 0.03, valueMin: 0.19, photo: 0.70, rightMargin: 0.01 };

export function ktpLayout(lines: OcrLine[], pageWidth = Infinity): KtpLayout | null {
  const rows: KtpRow[] = [];
  const seen = new Set<Label>();
  for (const line of lines) {
    const m = matchLabel(line.words, line.text);
    if (!m || seen.has(m.label)) continue;
    seen.add(m.label);
    const labelWords = line.words.slice(0, m.n);
    let rest = line.words.slice(m.n);
    let colonX1: number | null = null;
    // Titik dua bisa berdiri sendiri, menempel di label ("Alamat:"), atau menempel di nilai (":KP.X").
    const lastLabel = labelWords[labelWords.length - 1];
    if (lastLabel && /[:;]$/.test(lastLabel.text)) colonX1 = lastLabel.bbox.x1;
    while (rest.length && isColon(rest[0].text)) { colonX1 = rest[0].bbox.x1; rest = rest.slice(1); }
    // Titik dua yang salah baca menjadi satu karakter ("7", "i", "|") di depan nilai: anggap titik dua.
    while (rest.length > 1 && colonLike(rest[0].text) && rest[1].bbox.x0 - rest[0].bbox.x1 > 0) {
      colonX1 = rest[0].bbox.x1; rest = rest.slice(1);
    }
    if (rest[0] && /^[:;]/.test(rest[0].text)) {
      const w = rest[0];
      colonX1 = w.bbox.x0 + (w.bbox.x1 - w.bbox.x0) / Math.max(1, w.text.length);
    }
    const lb = labelWords.map((w) => w.bbox);
    rows.push({
      label: m.label, line, value: rest, colonX1,
      labelBox: { x0: Math.min(...lb.map((b) => b.x0)), y0: Math.min(...lb.map((b) => b.y0)), x1: Math.max(...lb.map((b) => b.x1)), y1: Math.max(...lb.map((b) => b.y1)) },
    });
  }
  if (rows.length < 2) return null;

  const lineH = median(rows.filter((r) => r.label !== 'nik').map((r) => r.labelBox.y1 - r.labelBox.y0)) || median(rows.map((r) => r.labelBox.y1 - r.labelBox.y0));
  const labelX0 = median(rows.filter((r) => !INDENTED.has(r.label)).map((r) => r.labelBox.x0));
  const valueStarts = rows.map((r) => (r.value[0] ? startOf(r.value[0], lineH) : null)).filter((v): v is number => v !== null);
  const colonStarts = rows.map((r) => r.colonX1).filter((v): v is number => v !== null);
  const valueLeft = valueStarts.length ? median(valueStarts) : colonStarts.length ? median(colonStarts) + 0.4 * lineH : NaN;
  if (!Number.isFinite(valueLeft) || !Number.isFinite(labelX0)) return null;

  // Lebar kartu: dari kop (PROVINSI/KABUPATEN dicetak di tengah kartu) jika ada, jika tidak dari kolom nilai.
  const topY = Math.min(...rows.map((r) => r.labelBox.y0));
  const heads = lines.filter((l) => l.bbox.y1 <= topY + lineH && /^(PROVINSI|KABUPATEN|KOTA)\b/i.test(l.text.trim()));
  let cardW = (valueLeft - labelX0) / P.valueMin;
  if (heads.length) {
    const center = median(heads.map((l) => (l.bbox.x0 + l.bbox.x1) / 2));
    const w = (center - labelX0) / (0.5 - P.label);
    if (w > (valueLeft - labelX0) * 2 && w < cardW * 1.6) cardW = w;
  }
  const cardLeft = labelX0 - P.label * cardW;
  const rightLimit = Math.min(pageWidth, cardLeft + (P.photo - P.rightMargin) * cardW);

  const layout: KtpLayout = { rows, byLabel: {}, lineH, valueLeft, rightLimit };
  inferMissingRows(layout);
  layout.rows.sort((a, b) => a.labelBox.y0 - b.labelBox.y0);
  for (const r of layout.rows) layout.byLabel[r.label] ??= r;
  return layout;
}

/** Tepi kiri nilai; jika titik dua menempel di kata pertama, lewati satu karakter. */
function startOf(w: OcrWord, h: number): number {
  if (/^[:;]/.test(w.text)) return w.bbox.x0 + Math.min(0.5 * h, (w.bbox.x1 - w.bbox.x0) / Math.max(1, w.text.length));
  return w.bbox.x0;
}

/**
 * Baris di bawah NIK berjarak sama. Jika label alamat, RT/RW, kelurahan, atau kecamatan tidak
 * terbaca di pass pertama, posisinya diperkirakan dari baris lain yang terbaca (paling sedikit dua).
 */
function inferMissingRows(L: KtpLayout) {
  const pts = L.rows.filter((r) => ROW_ORDER.includes(r.label))
    .map((r) => ({ i: ROW_ORDER.indexOf(r.label), y: (r.labelBox.y0 + r.labelBox.y1) / 2 }));
  const fit = (ps: typeof pts) => {
    if (new Set(ps.map((p) => p.i)).size < 2) return null;
    const n = ps.length, mi = ps.reduce((s, p) => s + p.i, 0) / n, my = ps.reduce((s, p) => s + p.y, 0) / n;
    const b = ps.reduce((s, p) => s + (p.i - mi) * (p.y - my), 0) / ps.reduce((s, p) => s + (p.i - mi) ** 2, 0);
    return { a: my - b * mi, b };
  };
  const tol = 0.45 * L.lineH;
  let f = fit(pts);
  if (!f) return;
  // Satu label yang salah posisi (salah baca) dibuang sebagai pencilan, lalu dicocokkan ulang.
  const inl = pts.filter((p) => Math.abs(f!.a + f!.b * p.i - p.y) <= tol);
  if (inl.length < pts.length) {
    if (inl.length < 3) return;
    f = fit(inl);
    if (!f) return;
  }
  const { a, b } = f;
  // Jarak antarbaris harus wajar dan titik-titiknya harus segaris; jika tidak, jangan menebak.
  if (!(b > L.lineH * 1.1 && b < L.lineH * 3.5)) return;
  if (inl.some((p) => Math.abs(a + b * p.i - p.y) > tol)) return;
  for (const label of ['alamat', 'rtrw', 'keldesa', 'kecamatan'] as Label[]) {
    if (L.rows.some((r) => r.label === label)) continue;
    const cy = a + b * ROW_ORDER.indexOf(label);
    const x1 = L.valueLeft - 0.6 * L.lineH;
    L.rows.push({ label, line: null, value: [], colonX1: null, labelBox: { x0: x1 - 4 * L.lineH, y0: cy - L.lineH / 2, x1, y1: cy + L.lineH / 2 } });
  }
}

export type CropKey = 'nik' | 'rtrw' | 'alamat' | 'keldesa' | 'kecamatan';
export interface CropPlan { key: CropKey; rect: BBox; lineH: number }

/**
 * Area NILAI yang dibaca ulang: mulai setelah titik dua, berhenti sebelum pas foto, dan tidak
 * memuat baris tetangga. Alamat dibaca sebagai satu blok sampai sebelum baris RT/RW, karena
 * alamat panjang bisa terpotong ke baris berikutnya.
 */
export function planCrops(L: KtpLayout, lines: OcrLine[], pageHeight = Infinity): CropPlan[] {
  const out: CropPlan[] = [];
  const h = L.lineH;
  const rowsY = L.rows.map((r) => ({ label: r.label, y0: r.labelBox.y0, y1: r.labelBox.y1 }));
  for (const key of ['nik', 'rtrw', 'alamat', 'keldesa', 'kecamatan'] as CropKey[]) {
    const r = L.byLabel[key];
    if (!r) continue;
    const rh = key === 'nik' ? r.labelBox.y1 - r.labelBox.y0 : h;
    let x0 = r.value[0] ? startOf(r.value[0], rh) - 0.25 * rh : L.valueLeft - 0.25 * rh;
    if (r.colonX1 !== null) x0 = Math.max(x0, r.colonX1 + 0.1 * rh);
    const x1 = L.rightLimit;
    if (x1 - x0 < 2 * rh) continue;
    const idx = rowsY.findIndex((y) => y.label === key);
    const prev = rowsY[idx - 1], next = rowsY[idx + 1];
    let y0 = r.labelBox.y0 - 0.3 * rh;
    let y1 = r.labelBox.y1 + 0.3 * rh;
    if (prev) y0 = Math.max(y0, (prev.y1 + r.labelBox.y0) / 2);
    if (key === 'alamat') {
      // Sampai sebelum baris berlabel berikutnya (biasanya RT/RW), paling banyak tiga baris tulisan.
      const stop = next ? next.y0 - 0.25 * h : y1 + 2 * h;
      y1 = Math.min(Math.max(y1, stop), r.labelBox.y0 + 4.2 * h);
    } else if (next) y1 = Math.min(y1, (r.labelBox.y1 + next.y0) / 2);
    // Baris lain (tanpa label) yang menyelip di antara baris berlabel juga tidak boleh ikut.
    for (const l of lines) {
      if (l === r.line || l.bbox.x1 < x0 || l.bbox.x0 > x1) continue;
      const cy = (l.bbox.y0 + l.bbox.y1) / 2;
      if (key === 'alamat' && cy > r.labelBox.y0 && cy < y1) continue; // baris lanjutan alamat
      if (cy < r.labelBox.y0 && l.bbox.y1 > y0) y0 = Math.max(y0, Math.min(l.bbox.y1, r.labelBox.y0 - 0.15 * rh));
      if (cy > r.labelBox.y1 && l.bbox.y0 < y1 && key !== 'alamat') y1 = Math.min(y1, Math.max(l.bbox.y0, r.labelBox.y1 + 0.15 * rh));
    }
    y0 = Math.max(0, y0); y1 = Math.min(pageHeight, y1);
    if (y1 - y0 < 0.8 * rh) continue;
    out.push({ key, rect: { x0: Math.max(0, x0), y0, x1, y1 }, lineH: rh });
  }
  return out;
}
