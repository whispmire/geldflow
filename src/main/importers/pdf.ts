import { pathToFileURL } from 'node:url';
import path from 'node:path';
import type { PdfLine, PdfItem } from './statements';
import { t as tr } from '../../shared/i18n';

let mod: any;

async function pdfjs() {
  if (mod) return mod;
  // pdfjs-dist is ESM-only; keep it external and load it lazily.
  mod = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const worker = require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs');
  mod.GlobalWorkerOptions.workerSrc = pathToFileURL(worker).href;
  return mod;
}

/** Extract visual text lines (top-to-bottom, left-to-right) with item coordinates. */
export async function pdfLines(buf: Uint8Array): Promise<PdfLine[]> {
  const lib = await pdfjs();
  const std = path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts').replace(/\\/g, '/') + '/';
  const task = lib.getDocument({ data: buf.slice(), isEvalSupported: false, useSystemFonts: false, disableFontFace: true, verbosity: 0, standardFontDataUrl: std });
  const doc = await task.promise;
  try {
    if (doc.numPages > 200) throw new Error(tr('Больше 200 страниц. Разделите выписку или используйте CSV.'));
    const out: PdfLine[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const raw = (await page.getTextContent()).items.filter((t: any) => typeof t.str === 'string' && t.str.trim());
      const items: PdfItem[] = raw.map((t: any) => ({ str: t.str.trim(), x: t.transform[4], y: t.transform[5], w: t.width || 0 }));
      items.sort((a, b) => b.y - a.y || a.x - b.x);
      const bands: { y: number; t: PdfItem[] }[] = [];
      for (const it of items) {
        const band = bands[bands.length - 1];
        if (!band || Math.abs(band.y - it.y) > 2.7) bands.push({ y: it.y, t: [it] }); else band.t.push(it);
      }
      for (const b of bands) {
        b.t.sort((a, c) => a.x - c.x);
        const line = b.t.map((t) => t.str).join(' ').replace(/\s+/g, ' ').trim();
        if (line) out.push({ line, page: p, y: b.y, items: b.t });
      }
      page.cleanup();
    }
    return out;
  } finally {
    await task.destroy();
  }
}
