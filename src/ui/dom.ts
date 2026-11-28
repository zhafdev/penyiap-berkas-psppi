import { STATUS_LABEL, type CheckItem } from '../core/result';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function toast(msg: string) {
  const t = $('toast') as HTMLElement & { _h?: number };
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = window.setTimeout(() => t.classList.remove('show'), 2200);
}

export function saveBlob(name: string, data: Blob | string) {
  const blob = typeof data === 'string' ? new Blob([data], { type: 'text/plain;charset=utf-8' }) : data;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export function renderItems(items: CheckItem[]): string {
  return items.map((i) => `<li class="s-${i.status}" data-id="${esc(i.id)}"><span class="tag">${STATUS_LABEL[i.status]}</span><span><b>${esc(i.title)}</b>${i.detail ? esc(i.detail) : ''}${i.fix && i.status !== 'lolos' ? `<span class="fix">Perbaikan: ${esc(i.fix)}</span>` : ''}</span></li>`).join('');
}

export function renderChecklist(prefix: string, labels: string[]): string {
  return labels.map((t, i) => `<label><input type="checkbox" data-check="${prefix}-${i}"> <span>${esc(t)}</span></label>`).join('');
}
