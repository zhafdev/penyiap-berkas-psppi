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
mountDocStep(app);
mountPhotoStep(app);
mountBiodataStep(app);
mountSimasterStep(app);
mountSummary();
// Dipasang terakhir: memulihkan isian setelah semua langkah siap.
mountPersist(app);
