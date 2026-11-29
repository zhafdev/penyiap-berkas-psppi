// Font situs PSPPI (Open Sans dan Lora, lisensi OFL) disimpan lokal bersama aplikasi.
import '@fontsource/open-sans/latin-400.css';
import '@fontsource/open-sans/latin-600.css';
import '@fontsource/open-sans/latin-700.css';
import '@fontsource/lora/latin-700.css';
import './ui/styles.css';
import { rules, validateRules } from './rules';
import { $, esc } from './ui/dom';
import { mountBiodataStep } from './ui/biodataStep';
import { mountDocStep } from './ui/docStep';
import { mountPersist } from './ui/persist';
import { mountPhotoStep } from './ui/photoStep';
import { mountSimasterStep } from './ui/simasterStep';
import { mountSummary } from './ui/summary';

const problems = validateRules(rules);
if (problems.length) console.error('rules.json tidak konsisten:', problems);

const src = rules.sources.find((s) => s.id === 'panduan-verifikator');
$('rulesInfo').innerHTML = esc(`Aturan versi ${rules.version}${src ? `, mengacu pada "${src.title}" (${src.publisher}, ${src.date})` : ''}.`);

const app = $('app');

// Mode uji: halaman terpisah di #mode-uji, tidak ditautkan dari navigasi utama.
if (location.hash === '#mode-uji') {
  $('summary').hidden = true;
  $('pageTitle').textContent = 'Mode Uji Penyiap Berkas';
  import('./test-mode').then((m) => m.mountTestMode(app));
} else {
  mountDocStep(app);
  mountPhotoStep(app);
  mountBiodataStep(app);
  mountSimasterStep(app);
  mountSummary();
  // Dipasang terakhir: memulihkan isian setelah semua langkah siap.
  mountPersist(app);
}
// Pindah antara aplikasi dan mode uji memuat ulang halaman supaya tidak ada data yang tercampur.
window.addEventListener('hashchange', (e) => {
  const was = new URL(e.oldURL).hash === '#mode-uji', now = location.hash === '#mode-uji';
  if (was !== now) location.reload();
});
