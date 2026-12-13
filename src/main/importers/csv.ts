/** Decode statement bytes: UTF-8 (with/without BOM), UTF-16, else Windows-1252. */
export function decodeText(buf: Uint8Array): string {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf.subarray(2));
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf.subarray(2));
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return new TextDecoder('utf-8').decode(buf.subarray(3));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

export function detectDelimiter(text: string): string {
  const head = text.split(/\r?\n/).slice(0, 5).join('\n');
  const score = (d: string) => {
    let n = 0, q = false;
    for (const ch of head) { if (ch === '"') q = !q; else if (!q && ch === d) n++; }
    return n;
  };
  return [';', ',', '\t', '|'].sort((a, b) => score(b) - score(a))[0];
}

/** RFC-4180 style CSV parser with quoted fields and embedded newlines. */
export function parseCsv(text: string, delim = detectDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else q = false;
      } else field += ch;
      continue;
    }
    if (ch === '"' && field === '') { q = true; continue; }
    if (ch === delim) { row.push(field); field = ''; continue; }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      continue;
    }
    field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

/** Normalize a header cell: lowercase ascii letters only (ä→a, ß→ss). */
export function headKey(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');
}

/** Find the header row (first row with ≥3 recognizable columns). */
export function findHeader(rows: string[][], known: string[]): number {
  const set = new Set(known);
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const hits = rows[i].filter((c) => set.has(headKey(c))).length;
    if (hits >= 3) return i;
  }
  return -1;
}

export function getter(head: string[], row: string[]) {
  const idx = new Map<string, number>();
  head.forEach((h, i) => { const k = headKey(h); if (!idx.has(k)) idx.set(k, i); });
  return (...keys: string[]) => {
    for (const k of keys) {
      const i = idx.get(k);
      if (i != null && row[i] != null && row[i].trim() !== '') return row[i].trim();
    }
    return '';
  };
}
