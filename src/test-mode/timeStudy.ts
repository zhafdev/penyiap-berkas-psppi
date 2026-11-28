import { rules } from '../rules';
import { esc, saveBlob } from '../ui/dom';
import { toCsv } from './csv';
import { mean, percentile } from './metrics';

const A = rules.acceptance;

export interface Session { penguji: string; mulai: number; selesai: number; catatan: string }
export interface HeuristicIssue { penguji: string; heuristik: string; masalah: string; skor: number }

/** Heuristik Nielsen untuk evaluasi heuristik (DR-05). */
export const HEURISTICS = [
  'Visibilitas status sistem', 'Kesesuaian dengan dunia nyata', 'Kendali dan kebebasan pengguna', 'Konsistensi dan standar',
  'Pencegahan kesalahan', 'Mengenali, bukan mengingat', 'Fleksibilitas dan efisiensi', 'Desain estetis dan minimalis',
  'Membantu mengenali, mendiagnosis, dan memulihkan kesalahan', 'Bantuan dan dokumentasi',
];

export const minutes = (s: Session) => (s.selesai - s.mulai) / 60000;

/** Ringkasan studi waktu (DR-05): menit per penguji dan jumlah masalah heuristik berskor ≥ 3. */
export function timeSummary(sessions: Session[], issues: HeuristicIssue[]) {
  const m = sessions.map(minutes);
  return {
    n: sessions.length,
    meanMin: mean(m), p95Min: percentile(m, 95), maxMin: m.length ? Math.max(...m) : null,
    withinTarget: m.filter((x) => x <= A.prepMaxMinutes).length,
    severe: issues.filter((i) => i.skor >= 3).length,
  };
}

const fmtMin = (v: number | null) => (v === null ? '–' : `${v.toFixed(1).replace('.', ',')} menit`);
const clock = (ms: number) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export function mountTimeStudy(el: HTMLElement) {
  const sessions: Session[] = [];
  const issues: HeuristicIssue[] = [];
  let running: { penguji: string; mulai: number } | null = null;
  let tick = 0;

  el.innerHTML = `
  <h2>4. Studi waktu dan evaluasi heuristik (DR-05)</h2>
  <p class="lead">Tekan Mulai saat penguji mulai menyiapkan seluruh berkas dengan alat, lalu Selesai ketika berkas dan isian siap diunggah. Target ≤ ${A.prepMaxMinutes} menit per penguji dan tidak ada masalah heuristik berskor ≥ 3.</p>
  <div class="row">
    <label class="f">Kode penguji <input id="tsId" type="text" placeholder="P01" autocomplete="off"></label>
    <button class="primary" id="tsStart">Mulai</button><button id="tsStop" disabled>Selesai</button>
    <b id="tsClock" aria-live="off">0:00</b>
  </div>
  <label class="f">Catatan sesi (opsional) <input id="tsNote" type="text" autocomplete="off"></label>
  <div id="tsList"></div>
  <h3>Masalah heuristik</h3>
  <div class="row heur">
    <select id="hHeur">${HEURISTICS.map((h, i) => `<option value="${i + 1}. ${esc(h)}">${i + 1}. ${esc(h)}</option>`).join('')}</select>
    <input id="hText" type="text" placeholder="Masalah yang ditemukan" autocomplete="off">
    <select id="hScore" aria-label="Skor keparahan"><option value="0">0 bukan masalah</option><option value="1">1 kosmetik</option><option value="2">2 kecil</option><option value="3">3 besar</option><option value="4">4 katastrofik</option></select>
    <button id="hAdd">Tambah</button>
  </div>
  <div id="hList"></div>
  <div class="row"><button class="primary" id="tsCsv">Unduh studi waktu dan heuristik (CSV)</button></div>`;

  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const render = () => {
    const s = timeSummary(sessions, issues);
    $('tsList').innerHTML = sessions.length ? `
      <p>Penguji: <b>${s.n}</b> · rata-rata <b>${fmtMin(s.meanMin)}</b> · maks ${fmtMin(s.maxMin)} · memenuhi target: <b>${s.withinTarget} dari ${s.n}</b></p>
      <div class="tablewrap"><table class="xc"><thead><tr><th>Penguji</th><th>Durasi</th><th>Catatan</th></tr></thead><tbody>
      ${sessions.map((x) => `<tr><td>${esc(x.penguji)}</td><td class="${minutes(x) <= A.prepMaxMinutes ? 'pass' : 'fail'}">${fmtMin(minutes(x))}</td><td>${esc(x.catatan)}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">Belum ada sesi.</p>';
    $('hList').innerHTML = issues.length ? `<p>Masalah berskor ≥ 3: <b class="${s.severe ? 'fail' : 'pass'}">${s.severe}</b></p>
      <ul>${issues.map((i) => `<li>[${i.skor}] ${esc(i.heuristik)}: ${esc(i.masalah)} <span class="muted">(${esc(i.penguji)})</span></li>`).join('')}</ul>` : '';
  };
  render();

  $('tsStart').addEventListener('click', () => {
    const id = $<HTMLInputElement>('tsId').value.trim() || `P${String(sessions.length + 1).padStart(2, '0')}`;
    running = { penguji: id, mulai: Date.now() };
    $<HTMLButtonElement>('tsStart').disabled = true; $<HTMLButtonElement>('tsStop').disabled = false;
    tick = window.setInterval(() => { if (running) $('tsClock').textContent = clock(Date.now() - running.mulai); }, 500);
  });
  $('tsStop').addEventListener('click', () => {
    if (!running) return;
    clearInterval(tick);
    sessions.push({ ...running, selesai: Date.now(), catatan: $<HTMLInputElement>('tsNote').value.trim() });
    running = null;
    $<HTMLButtonElement>('tsStart').disabled = false; $<HTMLButtonElement>('tsStop').disabled = true;
    $<HTMLInputElement>('tsId').value = ''; $<HTMLInputElement>('tsNote').value = '';
    render();
  });
  $('hAdd').addEventListener('click', () => {
    const masalah = $<HTMLInputElement>('hText').value.trim();
    if (!masalah) return;
    issues.push({ penguji: $<HTMLInputElement>('tsId').value.trim() || sessions.at(-1)?.penguji || '', heuristik: $<HTMLSelectElement>('hHeur').value, masalah, skor: +$<HTMLSelectElement>('hScore').value });
    $<HTMLInputElement>('hText').value = '';
    render();
  });
  $('tsCsv').addEventListener('click', () => {
    const rows: Record<string, unknown>[] = [
      ...sessions.map((s) => ({ jenis: 'sesi', penguji: s.penguji, mulai: new Date(s.mulai).toISOString(), selesai: new Date(s.selesai).toISOString(), menit: minutes(s), catatan: s.catatan })),
      ...issues.map((i) => ({ jenis: 'heuristik', penguji: i.penguji, heuristik: i.heuristik, masalah: i.masalah, skor: i.skor })),
    ];
    saveBlob(`studi_waktu_${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows));
  });
}
