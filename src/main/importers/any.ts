// One entry point for every statement file: CSV, PDF, CAMT XML, MT940 and ZIP archives of them.
import path from 'node:path';
import { decodeText } from './csv';
import { parseStructured } from './camt';
import { parsePdfLines, parseStatementFile, type ParseResult } from './statements';
import { pdfLines } from './pdf';
import { isZip, unzip } from './zip';
import { t } from '../../shared/i18n';

export async function parseAny(name: string, buf: Uint8Array): Promise<ParseResult> {
  if (isZip(buf)) {
    const files = unzip(buf).filter((f) => /\.(xml|sta|mt940|txt|csv)$/i.test(f.name));
    if (!files.length) throw new Error(t('В архиве нет выписок (XML, CSV или MT940)'));
    const parts: ParseResult[] = [];
    for (const f of files) {
      try { parts.push(await parseAny(path.basename(f.name), f.data)); } catch (e) { if (files.length === 1) throw e; }
    }
    if (!parts.length) throw new Error(t('Не удалось прочитать ни одну выписку из архива'));
    return { kind: parts[0].kind, rows: parts.flatMap((p) => p.rows), warnings: parts.flatMap((p) => p.warnings) };
  }
  if (/\.pdf$/i.test(name) || Buffer.from(buf.subarray(0, 5)).toString() === '%PDF-') return parsePdfLines(await pdfLines(buf), name);
  return (await parseStructured(decodeText(buf))) || parseStatementFile(name, buf);
}
