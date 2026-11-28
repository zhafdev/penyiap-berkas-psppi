import type { Rect } from '../photo/types';
import { renderPage, type PageJob } from '../docs/render';

/**
 * Dialog potong manual. Seret di atas halaman untuk memilih area.
 * Hasil: Rect (0–1) jika diterapkan, null jika "Seluruh halaman", undefined jika batal.
 */
export function openCrop(page: PageJob): Promise<Rect | null | undefined> {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'crop';
    dlg.setAttribute('aria-label', 'Potong halaman');
    dlg.innerHTML = `
      <p class="muted">Seret di atas halaman untuk memilih bagian yang dipakai.</p>
      <canvas></canvas>
      <div class="row">
        <button class="primary" data-a="ok">Terapkan</button>
        <button data-a="all">Seluruh halaman</button>
        <button data-a="cancel">Batal</button>
      </div>`;
    document.body.appendChild(dlg);
    const cv = dlg.querySelector('canvas')!;
    const full = renderPage({ ...page, crop: null }, 1400);
    const maxW = Math.min(window.innerWidth * 0.9, 900), maxH = window.innerHeight * 0.62;
    const k = Math.min(maxW / full.width, maxH / full.height, 1);
    cv.width = Math.round(full.width * k); cv.height = Math.round(full.height * k);
    const x = cv.getContext('2d')!;
    let sel: Rect | null = page.crop ? { ...page.crop } : null;

    const draw = () => {
      x.drawImage(full, 0, 0, cv.width, cv.height);
      if (!sel) return;
      const r = { x: sel.x * cv.width, y: sel.y * cv.height, w: sel.w * cv.width, h: sel.h * cv.height };
      x.fillStyle = 'rgba(0,0,0,.45)';
      x.fillRect(0, 0, cv.width, r.y);
      x.fillRect(0, r.y + r.h, cv.width, cv.height - r.y - r.h);
      x.fillRect(0, r.y, r.x, r.h);
      x.fillRect(r.x + r.w, r.y, cv.width - r.x - r.w, r.h);
      x.strokeStyle = '#00a86b'; x.lineWidth = 3; x.strokeRect(r.x, r.y, r.w, r.h);
    };
    draw();

    let start: { x: number; y: number } | null = null;
    const pos = (e: PointerEvent) => {
      const b = cv.getBoundingClientRect();
      return { x: Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), y: Math.min(1, Math.max(0, (e.clientY - b.top) / b.height)) };
    };
    cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); start = pos(e); });
    cv.addEventListener('pointermove', (e) => {
      if (!start) return;
      const p = pos(e);
      sel = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) };
      draw();
    });
    cv.addEventListener('pointerup', () => { start = null; if (sel && (sel.w < 0.03 || sel.h < 0.03)) { sel = null; draw(); } });

    const done = (v: Rect | null | undefined) => { dlg.close(); dlg.remove(); resolve(v); };
    dlg.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest('button')?.dataset.a;
      if (a === 'ok') done(sel);
      else if (a === 'all') done(null);
      else if (a === 'cancel') done(undefined);
    });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); done(undefined); });
    dlg.showModal();
  });
}
