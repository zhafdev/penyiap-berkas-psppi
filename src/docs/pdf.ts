import { PDFDocument } from 'pdf-lib';

export interface JpegPage {
  jpeg: Uint8Array;
  w: number;
  h: number;
  /** Sisi panjang fisik halaman, inci. */
  inches: number;
}

/**
 * Menyusun halaman JPEG menjadi satu PDF, urut. Ukuran halaman mengikuti ukuran fisik
 * sehingga dpi efektif terbaca benar di penampil PDF. Metadata dikosongkan (tanpa data pribadi).
 */
export async function buildPdf(pages: JpegPage[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setProducer('Penyiap Berkas PSPPI');
  doc.setCreator('Penyiap Berkas PSPPI');
  for (const p of pages) {
    const img = await doc.embedJpg(p.jpeg);
    const ptPerPx = (p.inches * 72) / Math.max(p.w, p.h);
    const pw = p.w * ptPerPx, ph = p.h * ptPerPx;
    const page = doc.addPage([pw, ph]);
    page.drawImage(img, { x: 0, y: 0, width: pw, height: ph });
  }
  return doc.save({ useObjectStreams: true });
}
