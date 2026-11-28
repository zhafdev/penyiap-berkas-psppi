// Menyalin aset runtime (model, worker, wasm, traineddata) dari node_modules ke public/
// supaya di-self-host bersama build. Dijalankan otomatis setelah `npm install`.
import { cpSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = join(root, 'node_modules');

const copies = [
  // [sumber relatif node_modules, tujuan relatif public]
  ['@vladmandic/face-api/model/tiny_face_detector_model-weights_manifest.json', 'models/face/tiny_face_detector_model-weights_manifest.json'],
  ['@vladmandic/face-api/model/tiny_face_detector_model.bin', 'models/face/tiny_face_detector_model.bin'],
  ['@vladmandic/face-api/model/face_landmark_68_tiny_model-weights_manifest.json', 'models/face/face_landmark_68_tiny_model-weights_manifest.json'],
  ['@vladmandic/face-api/model/face_landmark_68_tiny_model.bin', 'models/face/face_landmark_68_tiny_model.bin'],
  // pdf.js: data CMap, font standar, dekoder wasm (JPX/JBIG2), dan profil ICC untuk merender PDF hasil scan
  ['pdfjs-dist/cmaps', 'pdfjs/cmaps'],
  ['pdfjs-dist/standard_fonts', 'pdfjs/standard_fonts'],
  ['pdfjs-dist/wasm', 'pdfjs/wasm'],
  ['pdfjs-dist/iccs', 'pdfjs/iccs'],
  // tesseract.js: worker, core (wasm, varian LSTM/SIMD), dan data bahasa ind + eng (best_int, LSTM)
  ['tesseract.js/dist/worker.min.js', 'tesseract/worker.min.js'],
  // Hanya varian *.wasm.js (wasm tertanam), LSTM saja; dipilih otomatis sesuai dukungan SIMD perangkat.
  ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract/core/tesseract-core-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract/core/tesseract-core-simd-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js', 'tesseract/core/tesseract-core-relaxedsimd-lstm.wasm.js'],
  ['@tesseract.js-data/ind/4.0.0_best_int/ind.traineddata.gz', 'tesseract/lang/ind.traineddata.gz'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'tesseract/lang/eng.traineddata.gz'],
];

let n = 0;
for (const [from, to] of copies) {
  const src = join(nm, from);
  if (!existsSync(src)) { console.warn(`copy-assets: tidak ditemukan ${from}`); continue; }
  const dst = join(root, 'public', to);
  mkdirSync(dirname(dst), { recursive: true });
  cpSync(src, dst, { recursive: true });
  n++;
}
console.log(`copy-assets: ${n}/${copies.length} aset disalin ke public/`);
