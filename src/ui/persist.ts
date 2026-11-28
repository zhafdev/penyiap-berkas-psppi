import { esc, toast } from './dom';
import { store } from './store';

/**
 * Penyimpanan opsional di perangkat (localStorage), hanya jika pengguna mencentang
 * "Ingat isian di perangkat ini". Yang disimpan: isian biodata, pilihan jenis pakaian,
 * dan centang manual. Berkas, foto, dan hasil OCR TIDAK pernah disimpan.
 */
export const STORAGE_KEY = 'penyiap-berkas-psppi';
const VERSION = 1;
const MAX_LEN = 2000;

export interface Saved {
  v: number;
  savedAt: string;
  fields: Record<string, string>;
  checks: Record<string, boolean>;
  profil: string | null;
  revisi: boolean;
}

/** Validasi data dari penyimpanan: hanya kunci dan tipe yang dikenal, nilai dipotong. Murni, untuk diuji. */
export function parseSaved(raw: string | null): Saved | null {
  if (!raw) return null;
  let o: unknown;
  try { o = JSON.parse(raw); } catch { return null; }
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  if (r.v !== VERSION) return null;
  const key = /^[a-zA-Z0-9_-]{1,40}$/;
  const fields: Record<string, string> = {};
  if (r.fields && typeof r.fields === 'object') {
    for (const [k, v] of Object.entries(r.fields as Record<string, unknown>)) if (key.test(k) && typeof v === 'string') fields[k] = v.slice(0, MAX_LEN);
  }
  const checks: Record<string, boolean> = {};
  if (r.checks && typeof r.checks === 'object') {
    for (const [k, v] of Object.entries(r.checks as Record<string, unknown>)) if (key.test(k) && typeof v === 'boolean') checks[k] = v;
  }
  const profil = typeof r.profil === 'string' && ['pria', 'wanita', 'jilbab'].includes(r.profil) ? r.profil : null;
  return { v: VERSION, savedAt: typeof r.savedAt === 'string' ? r.savedAt : '', fields, checks, profil, revisi: r.revisi === true };
}

function collect(): Saved {
  const fields: Record<string, string> = {};
  document.querySelectorAll<HTMLInputElement>('#langkah-2 [data-k]').forEach((el) => { if (el.value) fields[el.dataset.k!] = el.value; });
  const checks: Record<string, boolean> = {};
  document.querySelectorAll<HTMLInputElement>('input[type=checkbox][data-check]').forEach((el) => { if (el.checked) checks[el.dataset.check!] = true; });
  const profil = document.querySelector<HTMLInputElement>('input[name=profil]:checked')?.value ?? null;
  const revisi = (document.getElementById('simRevisi') as HTMLInputElement | null)?.checked ?? false;
  return { v: VERSION, savedAt: new Date().toISOString(), fields, checks, profil, revisi };
}

function apply(s: Saved) {
  const fire = (el: Element, type: string) => el.dispatchEvent(new Event(type, { bubbles: true }));
  if (s.profil) {
    const r = document.querySelector<HTMLInputElement>(`input[name=profil][value="${s.profil}"]`);
    if (r) { r.checked = true; fire(r, 'change'); }
  }
  // Kewarganegaraan dulu, karena menentukan isian paspor.
  const order = Object.keys(s.fields).sort((a, b) => (a === 'wn' ? -1 : b === 'wn' ? 1 : 0));
  for (const k of order) {
    const el = document.querySelector<HTMLInputElement>(`#langkah-2 [data-k="${k}"]`);
    if (el) { el.value = s.fields[k]; fire(el, 'input'); }
  }
  const rev = document.getElementById('simRevisi') as HTMLInputElement | null;
  if (rev && s.revisi) { rev.checked = true; fire(rev, 'change'); }
  for (const [k, v] of Object.entries(s.checks)) {
    const el = document.querySelector<HTMLInputElement>(`input[type=checkbox][data-check="${k}"]`);
    if (el && v) { el.checked = true; fire(el, 'change'); }
  }
}

export function mountPersist(root: HTMLElement) {
  root.insertAdjacentHTML('beforeend', `
<section class="step" id="data-perangkat" aria-labelledby="h-data">
  <h2 id="h-data">Data di perangkat ini</h2>
  <p class="lead">Secara bawaan tidak ada yang disimpan: menutup halaman menghapus semuanya. Jika kamu ingin melanjutkan nanti, centang pilihan di bawah. Yang disimpan hanya isian biodata, jenis pakaian, dan centang. Berkas, foto, dan hasil baca dokumen tidak pernah disimpan.</p>
  <label class="opt"><input type="checkbox" id="remember"> Ingat isian di perangkat ini</label>
  <p class="muted" id="rememberInfo">Jangan dicentang di komputer bersama atau milik orang lain.</p>
  <div class="row"><button id="wipe">Hapus semua data</button></div>
</section>`);

  const box = document.getElementById('remember') as HTMLInputElement;
  const info = document.getElementById('rememberInfo')!;
  let timer = 0;
  let restoring = false;
  /** Pesan "dipulihkan" dipertahankan sampai pengguna mengubah sesuatu. */
  let keepInfo = false;
  const save = () => {
    if (!box.checked || restoring) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(collect()));
      if (keepInfo) { keepInfo = false; return; }
      info.textContent = `Tersimpan di perangkat ini ${new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}. Jangan dicentang di komputer bersama.`;
    } catch {
      info.textContent = 'Peramban menolak menyimpan (mode privat atau penyimpanan penuh).';
    }
  };
  const saveSoon = () => { clearTimeout(timer); timer = window.setTimeout(save, 400); };
  store.subscribe(saveSoon);

  box.addEventListener('change', () => {
    if (box.checked) { save(); toast('Isian akan diingat di perangkat ini'); }
    else {
      try { localStorage.removeItem(STORAGE_KEY); } catch { /* abaikan */ }
      info.textContent = 'Tidak ada yang disimpan di perangkat ini.';
      toast('Isian tidak lagi disimpan');
    }
  });

  document.getElementById('wipe')!.addEventListener('click', () => {
    if (!confirm('Hapus semua data? Isian, berkas, foto, dan centang di halaman ini akan hilang, termasuk yang tersimpan di perangkat. Tindakan ini tidak bisa dibatalkan.')) return;
    try { localStorage.removeItem(STORAGE_KEY); sessionStorage.clear(); } catch { /* abaikan */ }
    location.reload();
  });

  // Pulihkan jika sebelumnya pengguna memilih untuk mengingat.
  let saved: Saved | null = null;
  try { saved = parseSaved(localStorage.getItem(STORAGE_KEY)); } catch { saved = null; }
  if (saved) {
    box.checked = true;
    restoring = true;
    apply(saved);
    restoring = false;
    keepInfo = true;
    const when = saved.savedAt ? new Date(saved.savedAt).toLocaleString('id-ID') : '';
    info.innerHTML = esc(`Isian dipulihkan dari perangkat ini${when ? ` (${when})` : ''}. Berkas dan foto perlu diunggah ulang.`);
  }
}
