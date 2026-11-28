import type { Page } from '@playwright/test';

/**
 * Membuat berkas fiktif di dalam halaman (canvas) lalu memasukkannya ke input file,
 * seperti pengguna memilih berkas. Tidak memakai foto atau dokumen orang sungguhan.
 */
export async function putGenerated(page: Page, selector: string, kind: 'ktp' | 'ijazah' | 'foto' | 'pdf') {
  await page.evaluate(async ({ selector, kind }) => {
    const toFile = async (c: HTMLCanvasElement, name: string) =>
      new File([await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.9))], name, { type: 'image/jpeg' });
    const canvas = (w: number, h: number, bg: string) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d')!; x.fillStyle = bg; x.fillRect(0, 0, w, h); x.fillStyle = '#111';
      return { c, x };
    };
    let file: File;
    if (kind === 'ktp') {
      const { c, x } = canvas(1600, 1010, '#cfe3f2');
      x.font = 'bold 44px Arial'; x.textAlign = 'center';
      x.fillText('PROVINSI JAWA TIMUR', 800, 70); x.fillText('KOTA MALANG', 800, 125);
      x.textAlign = 'left'; x.font = 'bold 46px Arial'; x.fillText('NIK', 40, 210); x.fillText(':  3573015708920003', 300, 210);
      x.font = '34px Arial';
      [['Nama', 'DEWI LESTARI'], ['Tempat/Tgl Lahir', 'MALANG, 17-08-1992'], ['Alamat', 'JL. IJEN NO. 3'], ['RT/RW', '001/002'],
        ['Kel/Desa', 'ORO-ORO DOWO'], ['Kecamatan', 'KLOJEN'], ['Agama', 'ISLAM'], ['Kewarganegaraan', 'WNI']]
        .forEach(([l, v], i) => { x.fillText(l, 40, 280 + i * 62); x.fillText(': ' + v, 400, 280 + i * 62); });
      file = await toFile(c, 'ktp.jpg');
    } else if (kind === 'ijazah') {
      const { c, x } = canvas(2480, 1754, '#fbf8f0');
      x.textAlign = 'center';
      x.font = 'bold 72px Georgia'; x.fillText('UNIVERSITAS CONTOH NUSANTARA', 1240, 200);
      x.font = 'bold 110px Georgia'; x.fillText('IJAZAH', 1240, 360);
      x.font = '52px Georgia'; x.fillText('Rektor dengan ini menyatakan bahwa', 1240, 520);
      x.font = 'bold 90px Georgia'; x.fillText('DEWI LESTARI', 1240, 680);
      x.font = '52px Georgia'; x.fillText('lahir di Malang pada tanggal 17 Agustus 1992', 1240, 800);
      x.fillText('telah menyelesaikan Program Sarjana Teknik Mesin', 1240, 900);
      file = await toFile(c, 'ijazah.jpg');
    } else if (kind === 'foto') {
      const { c, x } = canvas(900, 1200, '#fdfdfd');
      x.fillStyle = '#19191e'; x.fillRect(150, 800, 600, 400);
      x.fillStyle = '#d6aa8c'; x.beginPath(); x.ellipse(450, 500, 110, 140, 0, 0, 7); x.fill();
      file = await toFile(c, 'foto.jpg');
    } else {
      // PDF minimal buatan tangan (1 halaman, gambar JPEG) untuk menjalankan pdf.js.
      const { c, x } = canvas(1240, 1754, '#ffffff');
      x.font = 'bold 60px Arial'; x.fillText('SURAT KETERANGAN LULUS', 120, 200);
      x.font = '40px Arial'; x.fillText('PROGRAM STUDI PROGRAM PROFESI INSINYUR', 120, 300);
      const jpeg = new Uint8Array(await (await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.8))).arrayBuffer());
      const enc = new TextEncoder(); const parts: Uint8Array[] = []; const offs: number[] = []; let len = 0;
      const push = (b: Uint8Array) => { parts.push(b); len += b.length; };
      const obj = (n: number, body: string, stream?: Uint8Array) => {
        offs[n] = len; push(enc.encode(`${n} 0 obj\n${body}\n`));
        if (stream) { push(enc.encode('stream\n')); push(stream); push(enc.encode('\nendstream\n')); }
        push(enc.encode('endobj\n'));
      };
      push(enc.encode('%PDF-1.4\n'));
      const content = enc.encode('q 595 0 0 842 0 0 cm /Im0 Do Q');
      obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
      obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
      obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
      obj(4, `<< /Type /XObject /Subtype /Image /Width 1240 /Height 1754 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`, jpeg);
      obj(5, `<< /Length ${content.length} >>`, content);
      const xref = len; let xr = 'xref\n0 6\n0000000000 65535 f \n';
      for (let i = 1; i <= 5; i++) xr += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
      push(enc.encode(`${xr}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
      file = new File(parts as BlobPart[], 'skl.pdf', { type: 'application/pdf' });
    }
    const input = document.querySelector<HTMLInputElement>(selector)!;
    const dt = new DataTransfer(); dt.items.add(file); input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, { selector, kind });
}
