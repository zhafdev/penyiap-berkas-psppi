import { item, type CheckItem } from '../core/result';
import { rules } from '../rules';
import { fmtLong, fmtShort, type YMD } from './dates';
import { isAllCaps, squash, titleCase } from './text';

const B = rules.biodata;

/** Hasil perapian satu isian: nilai siap salin + butir pemeriksaan. */
export interface FieldEval { value: string; items: CheckItem[] }

const stripDot = (w: string) => w.toLowerCase().replace(/,$/, '').replace(/\.$/, '');
const GELAR_DEPAN = new Set(B.gelarDepan.map(stripDot));
const GELAR_DEPAN_WARN = new Set(B.gelarDepanPeringatan.map(stripDot));
const GELAR_BELAKANG = new Set(B.gelarBelakang.map(stripDot));

/** Nama: tanpa gelar, title case, apostrof dipertahankan. */
export function cleanName(raw: string): FieldEval {
  const items: CheckItem[] = [];
  let s = squash(raw);
  if (!s) return { value: '', items };
  // Gelar belakang setelah koma: "JONI ISKANDAR, S.T., M.T."
  if (s.includes(',')) {
    const [head, ...rest] = s.split(',');
    const tail = rest.join(',').trim();
    if (tail) items.push(item('nama-gelar', 'perbaiki', `Gelar dihapus: "${tail}"`, 'Nama ditulis tanpa gelar.', 'Salin nama tanpa gelar dari kolom "Siap disalin".'));
    s = head.trim();
  }
  let words = s.split(' ');
  while (words.length > 1) {
    const w = stripDot(words[0]);
    if (GELAR_DEPAN_WARN.has(w)) {
      items.push(item('nama-haji', 'perhatikan', `"${words[0]}" bisa gelar haji atau bagian nama`, undefined, 'Biarkan hanya jika tertulis persis begitu di ijazah S1.'));
      break;
    }
    if (!GELAR_DEPAN.has(w)) break;
    items.push(item('nama-gelar', 'perbaiki', `Gelar depan "${words[0]}" dihapus`, undefined, 'Salin nama tanpa gelar dari kolom "Siap disalin".'));
    words.shift();
  }
  while (words.length > 1 && GELAR_BELAKANG.has(stripDot(words[words.length - 1]))) {
    items.push(item('nama-gelar', 'perbaiki', `Gelar "${words[words.length - 1]}" dihapus`, undefined, 'Salin nama tanpa gelar dari kolom "Siap disalin".'));
    words.pop();
  }
  s = words.join(' ');
  if (isAllCaps(s)) items.push(item('nama-kapital', 'perhatikan', 'Huruf kapital semua diubah menjadi title case', undefined, 'Pakai nilai di kolom "Siap disalin".'));
  return { value: titleCase(s), items };
}

/** Tempat lahir: title case, bukan nama provinsi, peringatan ejaan. */
export function cleanPlace(raw: string): FieldEval {
  const items: CheckItem[] = [];
  const s = squash(raw);
  if (!s) return { value: '', items };
  const low = s.toLowerCase();
  let value = titleCase(s);
  if (B.provinsi.includes(low) && !B.provinsiJugaKota.includes(low)) {
    items.push(item('tempat-provinsi', 'perbaiki', `"${value}" adalah nama provinsi`, 'Tempat lahir ditulis kota atau kabupaten lengkap sesuai ijazah S1.',
      'Tulis kota/kabupaten persis seperti di ijazah, misalnya "Bandar Lampung", bukan "Lampung".'));
  } else if (B.provinsiJugaKota.includes(low)) {
    items.push(item('tempat-provinsi', 'perhatikan', `"${value}" bisa nama kota atau provinsi`, undefined, 'Pastikan sama persis dengan ijazah S1.'));
  }
  for (const e of B.ejaanPeringatan) {
    if (new RegExp(e.pola, 'i').test(s)) {
      items.push(item('tempat-ejaan', 'perhatikan', `Ejaan "${value}" sering berbeda (misalnya ${e.saran})`, undefined, 'Ikuti penulisan persis di ijazah S1, bukan ejaan yang biasa dipakai.'));
    }
  }
  if (isAllCaps(s)) items.push(item('tempat-kapital', 'perhatikan', 'Huruf kapital semua diubah menjadi title case', undefined, 'Pakai nilai di kolom "Siap disalin".'));
  value = value.replace(/\bKab\.?\s/i, 'Kabupaten ');
  return { value, items };
}

/** NIK: memperbaiki salah baca OCR yang umum (O→0, I/l→1, S→5, B→8, Z→2, G→6). */
export function ocrDigits(s: string): string {
  return s.replace(/[OoDQ]/g, '0').replace(/[Il|!]/g, '1').replace(/[Ss]/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/[Gb]/g, '6').replace(/[^0-9]/g, '');
}

/** Tanggal di NIK: DDMMYY pada digit 7–12, tanggal +40 untuk perempuan. */
export function nikDate(nik: string): { d: number; m: number; yy: number; female: boolean } | null {
  if (!/^\d{16}$/.test(nik)) return null;
  let d = +nik.slice(6, 8);
  const m = +nik.slice(8, 10), yy = +nik.slice(10, 12);
  const female = d > 40;
  if (female) d -= 40;
  return d >= 1 && d <= 31 && m >= 1 && m <= 12 ? { d, m, yy, female } : null;
}

export function checkNik(raw: string, birth: YMD | null): FieldEval {
  const items: CheckItem[] = [];
  const v = raw.replace(/[\s.\-]/g, '');
  if (!v) return { value: '', items };
  if (/\D/.test(v)) {
    items.push(item('nik-format', 'perbaiki', 'NIK hanya boleh berisi angka', undefined, 'Ketik ulang NIK sesuai KTP.'));
    return { value: v, items };
  }
  if (v.length !== B.nikLength) {
    items.push(item('nik-format', 'perbaiki', `NIK harus ${B.nikLength} digit, sekarang ${v.length} digit`, undefined, 'Cocokkan angka demi angka dengan KTP.'));
    return { value: v, items };
  }
  const nd = nikDate(v);
  if (!nd) items.push(item('nik-tanggal', 'perhatikan', 'Bagian tanggal lahir di NIK tidak wajar', 'Digit 7–12 NIK berisi tanggal, bulan, dan tahun lahir.', 'Cek ulang NIK dengan KTP.'));
  else if (birth) {
    const ok = nd.d === birth.d && nd.m === birth.m && nd.yy === birth.y % 100;
    const nikTxt = `${String(nd.d).padStart(2, '0')}-${String(nd.m).padStart(2, '0')}-${String(nd.yy).padStart(2, '0')}`;
    if (ok) items.push(item('nik-tanggal', 'lolos', 'Tanggal lahir di NIK cocok dengan tanggal lahir'));
    else items.push(item('nik-tanggal', 'perhatikan', `Tanggal di NIK (${nikTxt}) berbeda dengan tanggal lahir yang diisi`,
      nd.m !== birth.m && nd.d === birth.d ? 'Bulannya berbeda; cek apakah bulan tertukar (misalnya Maret dan Mei).' : undefined,
      'Cek ulang KTP dan ijazah. Tanggal lahir di SIMASTER mengikuti ijazah S1.'));
  }
  return { value: v, items };
}

/** LinkedIn: dinormalisasi ke https://www.linkedin.com/in/<slug>/ */
export function cleanLinkedIn(raw: string): FieldEval {
  const items: CheckItem[] = [];
  const s = raw.trim();
  if (!s) return { value: '', items };
  const m = s.match(/^(?:https?:\/\/)?(?:[a-z]{2,3}\.|www\.)?linkedin\.com\/in\/([^/?#\s]+)/i);
  if (!m) {
    const notProfile = /linkedin\.com\/?$/i.test(s) || /linkedin\.com\/(feed|company|search|mynetwork|jobs|home)/i.test(s);
    items.push(item('linkedin', 'perbaiki', 'Tautan LinkedIn bermasalah',
      notProfile ? 'Ini bukan tautan profil pribadi.' : 'Format tautan tidak dikenali.',
      'Buka profilmu di LinkedIn, lalu salin alamat yang berisi /in/nama-kamu.'));
    return { value: s, items };
  }
  const value = `${B.linkedinPrefix}${decodeURIComponent(m[1])}/`;
  if (value !== s) items.push(item('linkedin-rapi', 'lolos', 'Tautan dirapikan ke format https://www.linkedin.com/in/…/'));
  items.push(item('linkedin-publik', 'cek', 'Pastikan profil bisa dibuka publik', 'Buka tautan dari perangkat lain atau mode penyamaran tanpa login.'));
  return { value, items };
}

/** Alamat: wajib ada kode pos 5 digit. */
export function checkAddress(alamat: string, kodePos: string): FieldEval {
  const items: CheckItem[] = [];
  const a = squash(alamat).replace(/,\s*$/, '');
  const kp = kodePos.replace(/\D/g, '');
  if (!a) return { value: '', items };
  const inText = a.match(/\b\d{5}\b(?!.*\b\d{5}\b)/);
  const code = kp || inText?.[0] || '';
  if (kp && kp.length !== B.postalCodeLength) {
    items.push(item('kodepos', 'perbaiki', `Kode pos harus ${B.postalCodeLength} digit`, undefined, 'Cek kode pos kelurahanmu.'));
  } else if (!code) {
    items.push(item('kodepos', 'perbaiki', 'Alamat belum memuat kode pos', 'KTP tidak memuat kode pos, jadi perlu ditambahkan sendiri.', 'Isi kode pos 5 digit di kolom kode pos.'));
  }
  const value = kp && !a.includes(kp) ? `${a}, ${kp}` : a;
  return { value, items };
}

export const dateFormats = (d: YMD) => ({ short: fmtShort(d), long: fmtLong(d) });

/** Judul tugas akhir (Indonesia dan Inggris) selalu "-" menurut panduan verifikator. */
export const JUDUL_TA = '-';

/** Paspor dan tanggal berlakunya: WNI diisi "-"; WNA wajib nomor paspor. */
export function passportFields(wn: string, nomor: string, berlaku: string): { paspor: FieldEval; berlaku: FieldEval } {
  if (wn !== 'WNA') return { paspor: { value: '-', items: [] }, berlaku: { value: '-', items: [] } };
  const n = nomor.trim();
  return {
    paspor: { value: n, items: n ? [] : [item('paspor', 'perbaiki', 'WNA wajib mengisi nomor paspor', undefined, 'Isi nomor paspor sesuai paspor.')] },
    berlaku: { value: berlaku.trim() || '-', items: [] },
  };
}
