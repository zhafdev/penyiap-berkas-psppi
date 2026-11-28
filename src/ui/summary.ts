import { $, esc } from './dom';
import { store, tally } from './store';

export function mountSummary() {
  const el = $('summary');
  const render = () => {
    const t = tally();
    el.innerHTML = `<div class="wrap">
      <div>
        <div class="stamp ${t.ready ? 'ready' : 'notyet'}">${t.ready ? 'Siap unggah sesuai panduan' : 'Belum siap unggah'}</div>
        <div class="counts"><span><b>${t.perbaiki}</b> perlu diperbaiki</span><span><b>${t.belum}</b> belum diisi</span><span><b>${t.cekTotal - t.cek}/${t.cekTotal}</b> dicek sendiri</span></div>
      </div>
      <button class="small" id="toFirst" ${t.firstAnchor ? '' : 'disabled'} data-anchor="${esc(t.firstAnchor ?? '')}">Lihat butir yang belum beres</button>
    </div>`;
  };
  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('#toFirst') as HTMLElement | null;
    const a = b?.dataset.anchor;
    if (!a) return;
    const target = document.getElementById(a);
    if (!target) return;
    // Gulir ke butir pertama yang belum beres di bagian itu, jika ada.
    const first = target.querySelector<HTMLElement>('.s-perbaiki, .checks input:not(:checked)') ?? target;
    first.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (first instanceof HTMLInputElement) first.focus({ preventScroll: true });
  });
  store.subscribe(render);
  render();
}
