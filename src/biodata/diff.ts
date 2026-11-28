import { normQuotes } from './text';

export type DiffOp = { op: 'same' | 'del' | 'ins'; text: string };

/**
 * Diff per karakter (LCS). `a` = acuan (ijazah), `b` = pembanding.
 * 'del' = ada di acuan tetapi hilang di pembanding; 'ins' = tambahan di pembanding.
 */
export function charDiff(a: string, b: string): DiffOp[] {
  const n = a.length, m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: DiffOp[] = [];
  const push = (op: DiffOp['op'], ch: string) => {
    const last = out[out.length - 1];
    if (last && last.op === op) last.text += ch; else out.push({ op, text: ch });
  };
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { push('same', a[i]); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) { push('del', a[i]); i++; }
    else { push('ins', b[j]); j++; }
  }
  while (i < n) push('del', a[i++]);
  while (j < m) push('ins', b[j++]);
  return out;
}

const show = (s: string) => (s === ' ' ? 'spasi' : s.trim() === '' ? 'spasi' : `"${s}"`);

/** Penjelasan perbedaan dalam bahasa sehari-hari, misalnya `huruf "n" hilang`. */
export function describeDiff(ref: string, other: string): string[] {
  const a = normQuotes(ref), b = normQuotes(other);
  if (a === b) return [];
  if (a.toLowerCase() === b.toLowerCase()) return ['Hanya beda huruf besar/kecil.'];
  // Struktur dibandingkan tanpa membedakan huruf besar/kecil (title case diurus formatter),
  // supaya "Abdurrahman" vs "Abdur Rahman" terbaca sebagai beda spasi, bukan huruf tertukar.
  const ops = charDiff(a.toLowerCase(), b.toLowerCase());
  const msgs: string[] = [];
  for (let k = 0; k < ops.length; k++) {
    const o = ops[k], nx = ops[k + 1];
    if (o.op === 'del' && nx?.op === 'ins') {
      msgs.push(`${show(o.text)} tertulis ${show(nx.text)}`); k++;
    } else if (o.op === 'del') {
      if (/^\s+$/.test(o.text)) msgs.push('spasi hilang');
      else if (o.text === "'") msgs.push('apostrof hilang');
      else msgs.push(`huruf ${show(o.text)} hilang`);
    } else if (o.op === 'ins') {
      if (/^\s+$/.test(o.text)) msgs.push('ada spasi tambahan');
      else if (o.text === "'") msgs.push('ada apostrof tambahan');
      else msgs.push(`ada tambahan ${show(o.text)}`);
    }
  }
  return msgs;
}
