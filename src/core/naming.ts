/** "Joni Iskandar" → "joni_iskandar". Hanya huruf/angka ASCII; aksen dibuang. */
export function slugName(name: string): string {
  return name
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

/** Nama file rapi, misalnya `ijazah_s1_joni_iskandar.pdf`. */
export function fileName(base: string, ownerName: string, ext: string): string {
  const s = slugName(ownerName);
  return `${base}${s ? `_${s}` : ''}.${ext}`;
}
