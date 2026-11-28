import { $, esc } from './dom';
import { store, tally, type Issue } from './store';

/** Elemen pertama yang belum beres di dalam satu bagian, sesuai urutan tampil. */
export function firstIssueIn(section: HTMLElement): HTMLElement | null {
  const cands = section.querySelectorAll<HTMLElement>('.s-perbaiki, [data-missing], .checks:not([data-off]) input[type=checkbox]:not(:checked)');
  for (const el of cands) if (el.offsetParent !== null || el.matches('input[type=file]')) return el;
  return cands[0] ?? null;
}

function jump(anchor: string) {
  const sec = document.getElementById(anchor);
  if (!sec) return;
  sec.closest('details')?.setAttribute('open', '');
  const el = firstIssueIn(sec) ?? sec;
  el.closest('details')?.setAttribute('open', '');
  el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
  const focusable = el.matches('input, select, textarea, button') ? el : el.querySelector<HTMLElement>('input, select, textarea, button');
  focusable?.focus({ preventScroll: true });
}

const issueHtml = (i: Issue) => {
  const parts = [
    ...i.perbaiki.map((p) => `<li><span class="tag tag-bad">Perbaiki</span> ${esc(p.title)}</li>`),
    ...i.missing.map((m) => `<li><span class="tag tag-miss">Belum diisi</span> ${esc(m)}</li>`),
    ...(i.openManual.length ? [`<li><span class="tag tag-cek">Cek sendiri</span> ${i.openManual.length} butir belum dicentang</li>`] : []),
  ];
  return `<div class="iss"><button class="linkish" data-jump="${esc(i.anchor)}">${esc(i.title)}</button><ul>${parts.join('')}</ul></div>`;
};

export function mountSummary() {
  const el = $('summary');
  let openDetails = false;
  const render = () => {
    const t = tally();
    el.innerHTML = `<div class="wrap">
      <div>
        <div class="stamp ${t.ready ? 'ready' : 'notyet'}" role="status">${t.ready ? 'Siap unggah sesuai panduan' : 'Belum siap unggah'}</div>
        <div class="counts"><span><b>${t.perbaiki}</b> perlu diperbaiki</span><span><b>${t.belum}</b> belum diisi</span><span><b>${t.cekTotal - t.cek}/${t.cekTotal}</b> dicek sendiri</span></div>
      </div>
      <div class="sumbtn">
        <button class="small" id="toFirst" ${t.firstAnchor ? '' : 'disabled'} data-jump="${esc(t.firstAnchor ?? '')}">Lihat butir yang belum beres</button>
        <button class="small" id="sumDetails" aria-expanded="${openDetails}" aria-controls="sumList" ${t.issues.length ? '' : 'disabled'}>Rincian</button>
      </div>
      <div id="sumList" class="sumlist" ${openDetails && t.issues.length ? '' : 'hidden'}>${t.issues.map(issueHtml).join('')}</div>
      ${t.ready ? '<p class="muted sumnote">Keputusan akhir tetap ada pada verifikator Fakultas dan DPP UGM.</p>' : ''}
    </div>`;
  };
  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    if (b.id === 'sumDetails') { openDetails = !openDetails; render(); return; }
    if (b.dataset.jump) { openDetails = false; render(); jump(b.dataset.jump); }
  });
  store.subscribe(render);
  render();
}
