import { crossCheck } from '../biodata/crossCheck';
import { fmtShort, parseDate, sameDate, type YMD } from '../biodata/dates';
import { checkNik, cleanLinkedIn, cleanName, cleanPlace } from '../biodata/fields';
import type { CheckItem } from '../core/result';
import { PHOTO_RULES, parseBool, predictPhoto, type PhotoLabel } from './labels';
import { addObs, cer, emptyConfusion, mean, percentile, type Confusion } from './metrics';

// ---------------- Foto ----------------

export interface PhotoRun {
  label: PhotoLabel;
  items: CheckItem[];
  /** Waktu proses total per foto (ms). */
  ms: number;
  faceFound: boolean;
  audit?: { changed: number; total: number };
  error?: string;
}

export interface PhotoReport {
  n: number;
  perRule: Record<string, Confusion>;
  /** Foto yang semua labelnya "sesuai" tetapi mendapat minimal satu Perbaiki (DR-02). */
  overall: { correct: number; rejected: number };
  timeMs: { mean: number | null; p95: number | null; max: number | null };
  /** DR-07: foto dengan wajah terdeteksi yang tidak punya butir Perbaiki. */
  autoFix: { processed: number; passed: number; unchanged: number; passedAndUnchanged: number };
  noFace: number;
}

export function photoReport(runs: PhotoRun[]): PhotoReport {
  const perRule: Record<string, Confusion> = {};
  let correct = 0, rejected = 0, processed = 0, passed = 0, unchanged = 0, both = 0, noFace = 0;
  for (const r of runs) {
    if (r.error) continue;
    if (!r.faceFound) noFace++;
    for (const [rule, ok] of Object.entries(r.label.ok)) {
      perRule[rule] ??= emptyConfusion();
      addObs(perRule[rule], !ok, r.faceFound ? predictPhoto(r.items, rule) : null);
    }
    const labelled = Object.values(r.label.ok);
    if (labelled.length && labelled.every(Boolean)) {
      correct++;
      if (r.items.some((i) => i.status === 'perbaiki')) rejected++;
    }
    if (r.faceFound) {
      processed++;
      const pass = !r.items.some((i) => i.status === 'perbaiki');
      const same = !!r.audit && r.audit.changed === 0;
      if (pass) passed++;
      if (same) unchanged++;
      if (pass && same) both++;
    }
  }
  const times = runs.filter((r) => !r.error).map((r) => r.ms);
  return {
    n: runs.length, perRule,
    overall: { correct, rejected },
    timeMs: { mean: mean(times), p95: percentile(times, 95), max: times.length ? Math.max(...times) : null },
    autoFix: { processed, passed, unchanged, passedAndUnchanged: both },
    noFace,
  };
}

export const ruleLabel = (r: string) => PHOTO_RULES[r]?.label ?? BIO_RULES[r] ?? r;

// ---------------- Isian biodata (DR-01: nama/TTL, LinkedIn) ----------------

export const BIO_RULES: Record<string, string> = { nama: 'Nama sama dengan ijazah', ttl: 'Tempat/tanggal lahir sama dengan ijazah', linkedin: 'Tautan LinkedIn', nik: 'NIK 16 digit' };

export interface BioRow { id: string; ok: Record<string, boolean>; pred: Record<string, boolean>; notes: string }

/**
 * Satu baris CSV: `id,nama_isian,nama_ijazah,tempat_isian,tempat_ijazah,tanggal_isian,tanggal_ijazah,nik,linkedin,
 * nama_ok,ttl_ok,linkedin_ok,nik_ok`. Prediksi memakai validator dan cek silang yang sama dengan aplikasi.
 */
export function evalBioRow(r: Record<string, string>): BioRow {
  const d = (s?: string): YMD | null => (s ? parseDate(s) : null);
  const nama = cleanName(r.nama_isian ?? ''), tempat = cleanPlace(r.tempat_isian ?? '');
  const tIsi = d(r.tanggal_isian), tIj = d(r.tanggal_ijazah);
  const silang = crossCheck(
    { ijazah: { nama: r.nama_ijazah || undefined, tempat: r.tempat_ijazah || undefined, tanggal: tIj }, ktp: {} },
    { nama: nama.value, tempat: tempat.value, tanggal: tIsi }, false);
  const bad = (items: CheckItem[], ids?: string[]) => items.some((i) => i.status === 'perbaiki' && (!ids || ids.includes(i.id)));
  const pred: Record<string, boolean> = {
    nama: bad(nama.items) || bad(silang, ['silang-nama']) || !nama.value,
    ttl: bad(tempat.items) || bad(silang, ['silang-tempat', 'silang-tanggal']) || !tIsi,
    linkedin: bad(cleanLinkedIn(r.linkedin ?? '').items) || !(r.linkedin ?? '').trim(),
    nik: bad(checkNik(r.nik ?? '', tIsi).items) || !(r.nik ?? '').trim(),
  };
  const ok: Record<string, boolean> = {};
  for (const k of Object.keys(BIO_RULES)) { const b = parseBool(r[`${k}_ok`]); if (b !== null) ok[k] = b; }
  const notes = silang.filter((i) => i.status === 'perbaiki').map((i) => i.title).join('; ');
  return { id: r.id ?? '', ok, pred, notes };
}

export function bioReport(rows: BioRow[]): Record<string, Confusion> {
  const out: Record<string, Confusion> = {};
  for (const r of rows) for (const [k, ok] of Object.entries(r.ok)) {
    out[k] ??= emptyConfusion();
    addObs(out[k], !ok, r.pred[k]);
  }
  return out;
}

// ---------------- OCR ----------------

export const OCR_FIELDS = ['nama', 'tempat', 'tanggal', 'nik'] as const;
export type OcrField = (typeof OCR_FIELDS)[number];
export interface OcrRun { file: string; jenis: 'ijazah' | 'ktp'; truth: Partial<Record<OcrField, string>>; pred: Partial<Record<OcrField, string>>; ms: number; error?: string }

/** Normalisasi untuk "tepat sama": format yang sama dengan isian SIMASTER (title case, tanggal DD-MM-YYYY, NIK angka). */
export function normField(f: OcrField, v: string | undefined): string {
  if (!v) return '';
  if (f === 'nama') return cleanName(v).value;
  if (f === 'tempat') return cleanPlace(v).value;
  if (f === 'tanggal') { const d = parseDate(v); return d ? fmtShort(d) : v.trim(); }
  return v.replace(/\D/g, '');
}

export interface OcrFieldStat { n: number; exact: number; cerMean: number | null }

export function ocrReport(runs: OcrRun[]): { fields: Record<OcrField, OcrFieldStat>; timeMs: { mean: number | null; p95: number | null } } {
  const fields = Object.fromEntries(OCR_FIELDS.map((f) => [f, { n: 0, exact: 0, cerMean: null }])) as Record<OcrField, OcrFieldStat>;
  const cers: Record<OcrField, number[]> = { nama: [], tempat: [], tanggal: [], nik: [] };
  for (const r of runs) {
    if (r.error) continue;
    for (const f of OCR_FIELDS) {
      const t = normField(f, r.truth[f]);
      if (!t) continue;
      const p = normField(f, r.pred[f]);
      fields[f].n++;
      const same = f === 'tanggal' ? sameDate(parseDate(t), parseDate(p)) || t === p : p.toLowerCase() === t.toLowerCase();
      if (same) fields[f].exact++;
      cers[f].push(cer(p, t));
    }
  }
  for (const f of OCR_FIELDS) fields[f].cerMean = mean(cers[f]);
  const times = runs.filter((r) => !r.error).map((r) => r.ms);
  return { fields, timeMs: { mean: mean(times), p95: percentile(times, 95) } };
}
