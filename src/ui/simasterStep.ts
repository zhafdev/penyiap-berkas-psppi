import { rules } from '../rules';
import { esc } from './dom';
import { store } from './store';

const S = rules.simaster;

/** Langkah 3: daftar centang unggah di SIMASTER (dari panduan verifikator dan arahan admin). */
export function mountSimasterStep(root: HTMLElement) {
  const step = (s: { id: string; text: string; hint?: string }) =>
    `<label><input type="checkbox" data-check="sim-${s.id}"> <span>${esc(s.text)}${s.hint ? `<small class="muted">${esc(s.hint)}</small>` : ''}</span></label>`;
  root.insertAdjacentHTML('beforeend', `
<section class="step" id="langkah-3" aria-labelledby="h-sim">
  <h2 id="h-sim">Langkah 3 · Unggah di SIMASTER</h2>
  <p class="lead">${esc(S.warning)}</p>
  <p><a href="${esc(rules.links.panduan)}" target="_blank" rel="noopener noreferrer">Buka panduan resmi verifikator</a> · <a href="${esc(rules.links.simaster)}" target="_blank" rel="noopener noreferrer">Buka SIMASTER</a></p>
  <label class="opt"><input type="checkbox" id="simRevisi"> Ini perbaikan setelah berkas dikembalikan verifikator</label>
  <div class="checks steps" id="simChecks">${S.steps.map(step).join('')}</div>
  <div class="checks steps" id="simRev" hidden>${S.revisionSteps.map(step).join('')}</div>
</section>`);

  const done = new Map<string, boolean>();
  const report = () => {
    const revisi = (document.getElementById('simRevisi') as HTMLInputElement).checked;
    const list = [...S.steps, ...(revisi ? S.revisionSteps : [])];
    store.set('simaster', {
      title: 'Langkah SIMASTER',
      anchor: 'langkah-3',
      items: [],
      missing: [],
      manual: list.map((s) => ({ key: `sim-${s.id}`, label: s.text, done: !!done.get(`sim-${s.id}`) })),
    });
    document.getElementById('simRev')!.hidden = !revisi;
    document.getElementById('simRev')!.toggleAttribute('data-off', !revisi);
  };
  const sec = document.getElementById('langkah-3')!;
  sec.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.check) done.set(t.dataset.check, t.checked);
    report();
  });
  report();
}
