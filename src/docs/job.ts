import { rules } from '../rules';
import { fitUnder, type FitResult } from './fit';
import { buildPdf } from './pdf';
import type { Attempt, DocKind } from './plan';
import { encodeJpeg, orientedSize, renderPage, type PageJob } from './render';

/** Konversi + kompresi satu dokumen. Berjalan di worker atau thread utama. */
export async function convertDoc(kind: DocKind, pages: PageJob[], onTry?: (n: number, total: number, a: Attempt) => void): Promise<FitResult> {
  const specs = pages.map((p) => {
    const o = orientedSize(p);
    return { srcLong: Math.max(o.w, o.h), inches: p.inches };
  });
  // Cache render per sisi panjang supaya percobaan kualitas berikutnya tidak menggambar ulang.
  const cache = new Map<string, ReturnType<typeof renderPage>>();
  return fitUnder(specs, kind, rules.documents,
    async (i, longSide, q) => {
      const key = `${i}:${longSide}`;
      let c = cache.get(key);
      if (!c) {
        for (const k of [...cache.keys()]) if (k.startsWith(`${i}:`)) cache.delete(k);
        c = renderPage(pages[i], longSide);
        cache.set(key, c);
      }
      return { jpeg: await encodeJpeg(c, q), w: c.width, h: c.height };
    },
    buildPdf, onTry);
}
