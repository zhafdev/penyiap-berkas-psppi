/** Utilitas teks untuk isian biodata. */

export const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Title case yang mempertahankan apostrof dan tanda hubung: "ADIBA' NUR" → "Adiba' Nur". */
export function titleCase(s: string): string {
  return squash(s).toLowerCase().replace(/(^|[\s\-(./])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
}

export const isAllCaps = (s: string) => /\p{Lu}/u.test(s) && s === s.toUpperCase();

/** Jarak Levenshtein (untuk label/bulan yang salah baca OCR). */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

/** Menyamakan apostrof tipografis menjadi ' supaya perbandingan adil. */
export const normQuotes = (s: string) => s.replace(/[‘’ʼ`´]/g, "'");
