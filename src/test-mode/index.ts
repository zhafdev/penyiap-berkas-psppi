import { fmtShort } from '../biodata/dates';
import { loadFile } from '../docs/load';
import { renderPage } from '../docs/render';
import { recognize } from '../ocr/engine';
import { parseIjazah } from '../ocr/ijazahParser';
import { readKtp } from '../ocr/ktpRead';
import { noFaceChecks, photoChecks } from '../photo/checks';
import { decodeImage, PhotoEngine } from '../photo/client';
import { rules } from '../rules';
import { esc, saveBlob, toast } from '../ui/dom';
import { parseCsv, toCsv } from './csv';
import { bioReport, evalBioRow, ocrReport, OCR_FIELDS, photoReport, ruleLabel, type BioRow, type OcrRun, type PhotoRun } from './evaluate';
import { labelFromName, labelFromRow, PHOTO_RULES, predictPhoto, type PhotoLabel } from './labels';
import { accuracy, frr, pct, precision, recall, type Confusion } from './metrics';
import { mountTimeStudy } from './timeStudy';

const A = rules.acceptance;
const base = (n: string) => n.replace(/^.*[\\/]/, '').toLowerCase();
const sec = (ms: number | null) => (ms === null ? '–' : `${(ms / 1000).toFixed(2).replace('.', ',')} s`);
const mark = (ok: boolean | null) => (ok === null ? '<span class="muted">–</span>' : ok ? '<b class="pass">memenuhi</b>' : '<b class="fail">belum</b>');
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');

function confusionTable(per: Record<string, Confusion>, showFrr = true) {
  const rows = Object.entries(per).map(([k, c]) => {
    const r = recall(c), f = frr(c);
    return `<tr><th scope="row">${esc(ruleLabel(k))}</th><td>${c.tp}</td><td>${c.fn}</td><td>${c.fp}</td><td>${c.tn}</td><td>${c.notAssessed}</td>
      <td>${pct(r)} ${r === null ? '' : mark(r >= A.recallMin)}</td>${showFrr ? `<td>${pct(f)} ${f === null ? '' : mark(f <= A.frrMax)}</td>` : ''}<td>${pct(precision(c))}</td><td>${pct(accuracy(c))}</td></tr>`;
  }).join('');
  return `<div class="tablewrap"><table class="xc"><thead><tr><th>Aturan</th><th title="tidak sesuai, terdeteksi">TP</th><th title="tidak sesuai, lolos">FN</th><th title="sesuai, ditandai">FP</th><th title="sesuai, lolos">TN</th><th>Tidak dinilai</th>
    <th>Recall (≥${pct(A.recallMin, 0)})</th>${showFrr ? `<th>FRR (≤${pct(A.frrMax, 0)})</th>` : ''}<th>Presisi</th><th>Akurasi</th></tr></thead><tbody>${rows || '<tr><td colspan="10" class="muted">Belum ada label.</td></tr>'}</tbody></table></div>`;
}

const confusionCsv = (per: Record<string, Confusion>, uji: string) => Object.entries(per).map(([k, c]) => ({
  uji, aturan: k, tp: c.tp, fn: c.fn, fp: c.fp, tn: c.tn, tidak_dinilai: c.notAssessed,
  recall: recall(c), frr: frr(c), presisi: precision(c), akurasi: accuracy(c),
}));

const TEMPLATES = {
  foto: 'file,profil,latar_ok,proporsi_ok,bahu_ok,dasi_ok,gigi_ok\nrelawan01.jpg,pria,1,1,1,1,1\nrelawan02.jpg,jilbab,0,1,1,,1\n',
  bio: 'id,nama_isian,nama_ijazah,tempat_isian,tempat_ijazah,tanggal_isian,tanggal_ijazah,nik,linkedin,nama_ok,ttl_ok,linkedin_ok,nik_ok\n' +
    "B01,Ardiasyah Putra,ARDIANSYAH PUTRA,Bandar Lampung,BANDAR LAMPUNG,01-03-1985,1 Maret 1985,1871010103850001,https://www.linkedin.com/in/ardiansyah-putra/,0,1,1,1\n" +
    'B02,Siti Aminah,SITI AMINAH,Lampung,BANDAR LAMPUNG,01-05-1985,1 Maret 1985,187101410385000,http://www.linkedin.com,1,0,0,0\n',
  ocr: 'file,jenis,nama,tempat,tanggal,nik\nktp01.jpg,ktp,ADIBA NUR HASANAH,BANDAR LAMPUNG,01-03-1985,3404014103850001\nijazah01.pdf,ijazah,ADIBA NUR HASANAH,Bandar Lampung,1 Maret 1985,\n',
};

export function mountTestMode(root: HTMLElement) {
  root.innerHTML = `
<section class="step" id="mu-intro">
  <h2>Mode uji (untuk Bab V laporan)</h2>
  <p class="lead">Halaman ini mengukur kinerja alat terhadap data berlabel. Semua proses tetap di perangkat ini dan tidak ada yang disimpan; unduh hasil sebagai CSV sebelum menutup halaman. Target diambil dari <code>acceptance</code> di rules.json: recall ≥ ${pct(A.recallMin, 0)}, FRR ≤ ${pct(A.frrMax, 0)}, p95 ≤ ${A.p95MaxMs / 1000} s, foto hasil perbaikan lolos ≥ ${pct(A.autoFixPassMin, 0)}, penyiapan ≤ ${A.prepMaxMinutes} menit.</p>
  <p><a href="#">Kembali ke aplikasi</a></p>
</section>

<section class="step" id="mu-foto">
  <h2>1. Uji foto (DR-01, DR-02, DR-04, DR-07)</h2>
  <p class="lead">Pilih banyak foto sekaligus dan, jika ada, CSV label kebenaran. Tanpa CSV, label dibaca dari nama file: <code>ok_…</code> berarti semua aturan wajib sesuai; <code>salah-latar+bahu_…</code> berarti latar dan bahu tidak sesuai. Awalan <code>pria-</code>, <code>wanita-</code>, atau <code>jilbab-</code> menentukan jenis pakaian.</p>
  <div class="row"><label class="drop">Foto<input type="file" id="muFotoFiles" multiple accept="image/*,.heic,.heif"></label>
  <label class="drop">CSV label (opsional)<input type="file" id="muFotoCsv" accept=".csv,text/csv"></label></div>
  <div class="row"><button class="primary" id="muFotoRun">Jalankan uji foto</button><button class="small" data-tpl="foto">Unduh contoh CSV</button><span class="muted" id="muFotoProg"></span></div>
  <div id="muFotoOut"></div>
</section>

<section class="step" id="mu-bio">
  <h2>2. Uji isian biodata (DR-01 nama/TTL dan LinkedIn, DR-03)</h2>
  <p class="lead">CSV berisi isian peserta, data ijazah, dan label kebenaran. Alat menilai dengan validator dan cek silang yang sama seperti di aplikasi.</p>
  <div class="row"><label class="drop">CSV isian<input type="file" id="muBioCsv" accept=".csv,text/csv"></label><button class="small" data-tpl="bio">Unduh contoh CSV</button></div>
  <div id="muBioOut"></div>
</section>

<section class="step" id="mu-ocr">
  <h2>3. Uji OCR ijazah dan KTP</h2>
  <p class="lead">Pilih dokumen dan CSV kunci jawaban (<code>file,jenis,nama,tempat,tanggal,nik</code>). Hasilnya akurasi tepat-sama per isian (setelah dirapikan ke format SIMASTER) dan character error rate (CER).</p>
  <div class="row"><label class="drop">Dokumen<input type="file" id="muOcrFiles" multiple accept="application/pdf,.pdf,image/*,.heic,.heif"></label>
  <label class="drop">CSV kunci jawaban<input type="file" id="muOcrCsv" accept=".csv,text/csv"></label></div>
  <div class="row"><button class="primary" id="muOcrRun">Jalankan uji OCR</button><button class="small" data-tpl="ocr">Unduh contoh CSV</button><span class="muted" id="muOcrProg"></span></div>
  <div id="muOcrOut"></div>
</section>

<section class="step" id="mu-waktu"></section>`;

  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const readCsv = async (input: HTMLInputElement) => (input.files?.[0] ? parseCsv(await input.files[0].text()) : []);

  root.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    const t = b?.dataset.tpl as keyof typeof TEMPLATES | undefined;
    if (t) saveBlob(`contoh_label_${t}.csv`, '﻿' + TEMPLATES[t]);
  });

  // ---------------- Uji foto ----------------
  const engine = new PhotoEngine();
  engine.warmup();
  let photoRuns: PhotoRun[] = [];

  $('muFotoRun').addEventListener('click', async () => {
    const files = [...($('muFotoFiles') as HTMLInputElement).files ?? []];
    if (!files.length) { toast('Pilih foto dulu'); return; }
    const csv = await readCsv($('muFotoCsv'));
    const byName = new Map<string, PhotoLabel>();
    for (const r of csv) { const l = labelFromRow(r); if (l) byName.set(base(l.file), l); }
    const btn = $<HTMLButtonElement>('muFotoRun'); btn.disabled = true;
    photoRuns = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      $('muFotoProg').innerHTML = `<span class="spin"></span>Foto ${i + 1} dari ${files.length}: ${esc(f.name)}`;
      const label = byName.get(base(f.name)) ?? labelFromName(f.name) ?? { file: f.name, ok: {}, profil: 'pria' as const };
      const t0 = performance.now();
      try {
        const bmp = await decodeImage(f);
        const res = await engine.process(bmp, rules.photo.background.tolerance, true);
        const ms = performance.now() - t0;
        const items = res.measures && res.exported ? photoChecks(res.measures, res.exported, rules.photo, label.profil) : noFaceChecks();
        photoRuns.push({ label: { ...label, file: f.name }, items, ms, faceFound: !!res.measures, audit: res.audit });
      } catch (err) {
        photoRuns.push({ label: { ...label, file: f.name }, items: [], ms: performance.now() - t0, faceFound: false, error: err instanceof Error ? err.message : String(err) });
      }
    }
    btn.disabled = false;
    $('muFotoProg').textContent = `Selesai: ${files.length} foto.`;
    renderPhoto();
  });

  function renderPhoto() {
    const rep = photoReport(photoRuns);
    const af = rep.autoFix;
    const frrAll = rep.overall.correct ? rep.overall.rejected / rep.overall.correct : null;
    const passRate = af.processed ? af.passed / af.processed : null;
    const rules_ = Object.keys(PHOTO_RULES).filter((r) => photoRuns.some((x) => r in x.label.ok));
    $('muFotoOut').innerHTML = `
      <h3>Ringkasan</h3>
      <ul class="kpi">
        <li>Foto: <b>${rep.n}</b> (wajah tidak terdeteksi: ${rep.noFace}; gagal dibuka: ${photoRuns.filter((r) => r.error).length})</li>
        <li>DR-02 · FRR keseluruhan pada foto yang benar: <b>${pct(frrAll)}</b> (${rep.overall.rejected} dari ${rep.overall.correct}) ${frrAll === null ? '' : mark(frrAll <= A.frrMax)}</li>
        <li>DR-04 · Waktu per foto: rata-rata <b>${sec(rep.timeMs.mean)}</b>, p95 <b>${sec(rep.timeMs.p95)}</b>, maks ${sec(rep.timeMs.max)} ${rep.timeMs.p95 === null ? '' : mark(rep.timeMs.p95 <= A.p95MaxMs)}</li>
        <li>DR-07 · Foto hasil perbaikan otomatis tanpa Perbaiki: <b>${pct(passRate)}</b> (${af.passed} dari ${af.processed}) ${passRate === null ? '' : mark(passRate >= A.autoFixPassMin)}</li>
        <li>Wajah dan pakaian tidak berubah satu piksel pun (di luar latar, kecuali pita tepi 2 px): <b>${pct(af.processed ? af.unchanged / af.processed : null)}</b>; lolos dan tidak berubah: <b>${pct(af.processed ? af.passedAndUnchanged / af.processed : null)}</b></li>
      </ul>
      <h3>Per aturan (DR-01)</h3>
      ${confusionTable(rep.perRule)}
      <p class="muted">Positif = tidak sesuai. "Tidak dinilai" (misalnya Cek sendiri atau wajah tidak terdeteksi) dihitung sebagai tidak terdeteksi.</p>
      <div class="row"><button class="primary" id="muFotoCsvOut">Unduh hasil per foto (CSV)</button><button id="muFotoSumOut">Unduh ringkasan (CSV)</button></div>
      <h3>Per foto</h3>
      <div class="tablewrap"><table class="xc"><thead><tr><th>File</th>${rules_.map((r) => `<th>${esc(r)}</th>`).join('')}<th>Waktu</th><th>Piksel berubah</th><th>Butir Perbaiki</th></tr></thead><tbody>
      ${photoRuns.map((r) => `<tr><td>${esc(r.label.file)}</td>${rules_.map((k) => {
        if (!(k in r.label.ok)) return '<td class="muted">–</td>';
        const p = r.faceFound ? predictPhoto(r.items, k) : null, truthBad = !r.label.ok[k];
        const cls = p === null ? 'muted' : (p === truthBad ? 'pass' : 'fail');
        return `<td class="${cls}">${truthBad ? 'salah' : 'ok'} → ${p === null ? 'tidak dinilai' : p ? 'ditandai' : 'lolos'}</td>`;
      }).join('')}<td>${sec(r.ms)}</td><td>${r.audit ? r.audit.changed : '–'}</td><td>${esc(r.error ?? r.items.filter((i) => i.status === 'perbaiki').map((i) => i.title).join('; '))}</td></tr>`).join('')}
      </tbody></table></div>`;
    $('muFotoCsvOut').addEventListener('click', () => {
      const rows = photoRuns.map((r) => {
        const o: Record<string, unknown> = { file: r.label.file, profil: r.label.profil, wajah_terdeteksi: r.faceFound ? 1 : 0, waktu_ms: Math.round(r.ms), piksel_berubah: r.audit?.changed ?? '', piksel_diaudit: r.audit?.total ?? '', galat: r.error ?? '' };
        for (const k of Object.keys(PHOTO_RULES)) {
          o[`${k}_label_ok`] = k in r.label.ok ? (r.label.ok[k] ? 1 : 0) : '';
          const p = r.faceFound ? predictPhoto(r.items, k) : null;
          o[`${k}_ditandai`] = p === null ? '' : p ? 1 : 0;
        }
        o.butir = r.items.filter((i) => i.status !== 'lolos').map((i) => `${i.status}:${i.id}`).join(' ');
        return o;
      });
      saveBlob(`uji_foto_per_foto_${stamp()}.csv`, toCsv(rows));
    });
    $('muFotoSumOut').addEventListener('click', () => {
      const rows: Record<string, unknown>[] = [
        ...confusionCsv(rep.perRule, 'foto'),
        { uji: 'foto', aturan: 'FRR_keseluruhan', frr: frrAll },
        { uji: 'foto', aturan: 'waktu_ms', rata_rata: rep.timeMs.mean, p95: rep.timeMs.p95, maks: rep.timeMs.max },
        { uji: 'foto', aturan: 'perbaikan_otomatis', diproses: af.processed, lolos: af.passed, tidak_berubah: af.unchanged, lolos_dan_tidak_berubah: af.passedAndUnchanged },
      ];
      saveBlob(`uji_foto_ringkasan_${stamp()}.csv`, toCsv(rows));
    });
  }

  // ---------------- Uji isian biodata ----------------
  let bioRows: BioRow[] = [];
  $('muBioCsv').addEventListener('change', async (e) => {
    const rows = await readCsv(e.target as HTMLInputElement);
    bioRows = rows.map(evalBioRow);
    const per = bioReport(bioRows);
    $('muBioOut').innerHTML = `${confusionTable(per)}
      <div class="row"><button class="primary" id="muBioCsvOut">Unduh hasil (CSV)</button></div>
      <div class="tablewrap"><table class="xc"><thead><tr><th>ID</th>${Object.keys(per).map((k) => `<th>${esc(k)}</th>`).join('')}<th>Catatan cek silang</th></tr></thead><tbody>
      ${bioRows.map((r) => `<tr><td>${esc(r.id)}</td>${Object.keys(per).map((k) => k in r.ok ? `<td class="${r.pred[k] === !r.ok[k] ? 'pass' : 'fail'}">${r.ok[k] ? 'ok' : 'salah'} → ${r.pred[k] ? 'ditandai' : 'lolos'}</td>` : '<td class="muted">–</td>').join('')}<td>${esc(r.notes)}</td></tr>`).join('')}
      </tbody></table></div>`;
    $('muBioCsvOut').addEventListener('click', () => {
      const rows2 = bioRows.map((r) => ({ id: r.id, ...Object.fromEntries(Object.keys(r.pred).flatMap((k) => [[`${k}_label_ok`, k in r.ok ? (r.ok[k] ? 1 : 0) : ''], [`${k}_ditandai`, r.pred[k] ? 1 : 0]])), catatan: r.notes }));
      saveBlob(`uji_biodata_${stamp()}.csv`, toCsv([...rows2, ...confusionCsv(per, 'biodata')]));
    });
  });

  // ---------------- Uji OCR ----------------
  let ocrRuns: OcrRun[] = [];
  $('muOcrRun').addEventListener('click', async () => {
    const files = [...($('muOcrFiles') as HTMLInputElement).files ?? []];
    if (!files.length) { toast('Pilih dokumen dulu'); return; }
    const key = new Map((await readCsv($('muOcrCsv'))).map((r) => [base(r.file ?? ''), r]));
    const btn = $<HTMLButtonElement>('muOcrRun'); btn.disabled = true;
    ocrRuns = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      $('muOcrProg').innerHTML = `<span class="spin"></span>Dokumen ${i + 1} dari ${files.length}: ${esc(f.name)}`;
      const k = key.get(base(f.name)) ?? {};
      const jenis = ((k.jenis ?? '').toLowerCase() === 'ktp' || (!k.jenis && /ktp/i.test(f.name))) ? 'ktp' as const : 'ijazah' as const;
      const truth = Object.fromEntries(OCR_FIELDS.map((x) => [x, k[x] ?? ''])) as OcrRun['truth'];
      const t0 = performance.now();
      try {
        const lf = await loadFile(f);
        const image = renderPage(lf.pages[0], rules.ocr.renderLongSide);
        const page = await recognize(image);
        let pred: OcrRun['pred'];
        if (jenis === 'ktp') {
          // Sama dengan aplikasi: pass pertama lalu baca ulang per area.
          const d = (await readKtp(image, page)).data;
          pred = { nama: d.nama?.value, tempat: d.tempat?.value, tanggal: d.tanggal ? fmtShort(d.tanggal.value) : undefined, nik: d.nik?.value };
        } else {
          const d = parseIjazah(page.lines);
          pred = { nama: d.nama[0]?.value, tempat: d.tempat[0]?.value, tanggal: d.tanggal[0] ? fmtShort(d.tanggal[0].value) : undefined };
        }
        lf.pages.forEach((p) => p.bitmap.close());
        ocrRuns.push({ file: f.name, jenis, truth, pred, ms: performance.now() - t0 });
      } catch (err) {
        ocrRuns.push({ file: f.name, jenis, truth, pred: {}, ms: performance.now() - t0, error: err instanceof Error ? err.message : String(err) });
      }
    }
    btn.disabled = false;
    $('muOcrProg').textContent = `Selesai: ${files.length} dokumen.`;
    const rep = ocrReport(ocrRuns);
    $('muOcrOut').innerHTML = `
      <div class="tablewrap"><table class="xc"><thead><tr><th>Isian</th><th>Jumlah berkunci</th><th>Tepat sama</th><th>Akurasi</th><th>CER rata-rata</th></tr></thead><tbody>
      ${OCR_FIELDS.map((x) => { const s = rep.fields[x]; return `<tr><th scope="row">${x}</th><td>${s.n}</td><td>${s.exact}</td><td>${pct(s.n ? s.exact / s.n : null)}</td><td>${pct(s.cerMean)}</td></tr>`; }).join('')}
      </tbody></table></div>
      <p>Waktu per dokumen: rata-rata <b>${sec(rep.timeMs.mean)}</b>, p95 <b>${sec(rep.timeMs.p95)}</b>.</p>
      <div class="row"><button class="primary" id="muOcrCsvOut">Unduh hasil (CSV)</button></div>
      <div class="tablewrap"><table class="xc"><thead><tr><th>File</th><th>Jenis</th>${OCR_FIELDS.map((x) => `<th>${x}: kunci → baca</th>`).join('')}<th>Waktu</th></tr></thead><tbody>
      ${ocrRuns.map((r) => `<tr><td>${esc(r.file)}</td><td>${r.jenis}</td>${OCR_FIELDS.map((x) => `<td>${esc(r.truth[x] || '–')} → ${esc(r.pred[x] || '–')}</td>`).join('')}<td>${sec(r.ms)}${r.error ? ` <span class="fail">${esc(r.error)}</span>` : ''}</td></tr>`).join('')}
      </tbody></table></div>`;
    $('muOcrCsvOut').addEventListener('click', () => {
      const rows = ocrRuns.map((r) => ({ file: r.file, jenis: r.jenis, waktu_ms: Math.round(r.ms), galat: r.error ?? '',
        ...Object.fromEntries(OCR_FIELDS.flatMap((x) => [[`${x}_kunci`, r.truth[x] ?? ''], [`${x}_baca`, r.pred[x] ?? '']])) }));
      const sum = OCR_FIELDS.map((x) => ({ file: `RINGKASAN_${x}`, jenis: '', waktu_ms: '', galat: '', [`${x}_kunci`]: `n=${rep.fields[x].n}`, [`${x}_baca`]: `akurasi=${rep.fields[x].n ? (rep.fields[x].exact / rep.fields[x].n).toFixed(4) : ''};cer=${rep.fields[x].cerMean?.toFixed(4) ?? ''}` }));
      saveBlob(`uji_ocr_${stamp()}.csv`, toCsv([...rows, ...sum]));
    });
  });

  mountTimeStudy($('mu-waktu'));
}
