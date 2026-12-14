// ISO 20022 CAMT.052 / .053 / .054 bank statements (XML) and SWIFT MT940 (.sta).
import { XMLParser } from 'fast-xml-parser';
import type { ImportKind } from '../../shared/types';
import { clean } from '../../shared/util';
import { accountIdOf, bankTxRows, fromLibTx, type BankTx } from './banktx';
import type { ParseResult } from './statements';
import { t as tr } from '../../shared/i18n';

const arr = <T>(v: T | T[] | undefined | null): T[] => (v == null ? [] : Array.isArray(v) ? v : [v]);
const txt = (v: any): string => (v == null ? '' : typeof v === 'object' ? String(v['#text'] ?? '') : String(v));

export function isCamt(text: string): boolean {
  return /<(\w+:)?(BkToCstmrStmt|BkToCstmrAcctRpt|BkToCstmrDbtCdtNtfctn)\b/.test(text.slice(0, 4000));
}

export function isMt940(text: string): boolean {
  return /(^|\n):20:/.test(text) && /\n:6[01][FM]?:/.test(text) && /\n:61:/.test(text);
}

function amountOf(node: any): { cents: number; ccy: string } {
  const raw = txt(node).replace(',', '.');
  const ccy = (typeof node === 'object' && node?.['@_Ccy']) || 'EUR';
  return { cents: Math.round(parseFloat(raw) * 100), ccy };
}

function dateOf(node: any): string {
  const s = txt(node?.Dt ?? node?.DtTm ?? node);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
}

function partyName(p: any): string {
  return clean(txt(p?.Nm ?? p?.Pty?.Nm));
}

export interface CamtStatement { iban: string; currency: string; txs: BankTx[]; closing?: { date: string; cents: number } }

export function parseCamt(xml: string): CamtStatement[] {
  const parser = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false, trimValues: true });
  const doc = parser.parse(xml)?.Document;
  if (!doc) throw new Error(tr('Файл CAMT не содержит элемента Document'));
  const root = doc.BkToCstmrStmt || doc.BkToCstmrAcctRpt || doc.BkToCstmrDbtCdtNtfctn;
  if (!root) throw new Error(tr('Неизвестный тип CAMT: нужен camt.052, camt.053 или camt.054'));
  const reports = [...arr(root.Stmt), ...arr(root.Rpt), ...arr(root.Ntfctn)];
  const out: CamtStatement[] = [];
  for (const r of reports) {
    const iban = txt(r.Acct?.Id?.IBAN).replace(/\s/g, '');
    const currency = txt(r.Acct?.Ccy) || 'EUR';
    const txs: BankTx[] = [];
    for (const e of arr<any>(r.Ntry)) {
      const debit = txt(e.CdtDbtInd) === 'DBIT';
      const status = txt(e.Sts?.Cd ?? e.Sts);
      const pending = /PDNG|INFO/i.test(status);
      const reversal = txt(e.RvslInd) === 'true';
      const date = dateOf(e.BookgDt) || dateOf(e.ValDt);
      const valueDate = dateOf(e.ValDt) || undefined;
      const entryText = clean(txt(e.AddtlNtryInf));
      const details = arr<any>(e.NtryDtls).flatMap((d) => arr<any>(d.TxDtls));
      const parts = details.length > 1 && details.every((d) => d.Amt || d.AmtDtls?.TxAmt?.Amt) ? details : [details[0]];
      for (const d of parts) {
        const amt = amountOf(parts.length > 1 ? d.Amt ?? d.AmtDtls?.TxAmt?.Amt : e.Amt);
        if (!amt.cents || isNaN(amt.cents)) continue;
        const ownDebit = (d?.CdtDbtInd ? txt(d.CdtDbtInd) === 'DBIT' : debit) !== reversal;
        const rp = d?.RltdPties || {};
        const remote = ownDebit ? rp.Cdtr ?? rp.UltmtCdtr : rp.Dbtr ?? rp.UltmtDbtr;
        const remoteAcct = ownDebit ? rp.CdtrAcct : rp.DbtrAcct;
        const purpose = clean(arr(d?.RmtInf?.Ustrd).map(txt).join(' ')) || clean(arr(d?.RmtInf?.Strd).map((s: any) => txt(s?.CdtrRefInf?.Ref)).join(' '));
        const bookingText = clean(txt(d?.AddtlTxInf)) || entryText;
        txs.push({
          date, valueDate, amount: ownDebit ? -Math.abs(amt.cents) : Math.abs(amt.cents), currency: amt.ccy || currency,
          remoteName: partyName(remote), remoteIban: txt(remoteAcct?.Id?.IBAN), purpose, bookingText,
          e2e: txt(d?.Refs?.EndToEndId), mandate: txt(d?.Refs?.MndtId), bankRef: txt(e.AcctSvcrRef ?? d?.Refs?.AcctSvcrRef),
          pending, reversal,
        });
      }
    }
    const clbd = arr<any>(r.Bal).find((b) => /CLBD|CLAV/.test(txt(b.Tp?.CdOrPrtry?.Cd)));
    const closing = clbd ? { date: dateOf(clbd.Dt), cents: amountOf(clbd.Amt).cents * (txt(clbd.CdtDbtInd) === 'DBIT' ? -1 : 1) } : undefined;
    out.push({ iban, currency, txs, closing });
  }
  return out;
}

/** Banks wrap ":86:" at 65 characters, often right before a "?NN" subfield: join those lines. */
export function unwrap86(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let in86 = false;
  for (const l of lines) {
    if (/^:\d{2}[A-Z]?:/.test(l) || l.startsWith('-')) { in86 = l.startsWith(':86:'); out.push(l); continue; }
    if (in86 && out.length) out[out.length - 1] += l;
    else out.push(l);
  }
  return out.join('\n');
}

/** MT940 via the lib-fints parser (ESM, loaded on demand). */
export async function parseMt940(text: string): Promise<CamtStatement[]> {
  const { Mt940Parser } = await import('lib-fints');
  const statements = new Mt940Parser(unwrap86(text)).parse();
  return statements.map((s) => {
    const acct = String(s.account || '');
    const m = acct.match(/^(\d{8})\/(\d+)/);
    const iban = /^[A-Z]{2}\d{2}/.test(acct) ? acct : '';
    const currency = s.closingBalance?.currency || s.openingBalance?.currency || 'EUR';
    return {
      iban: iban || (m ? `BLZ:${m[1]}` : ''),
      currency,
      txs: s.transactions.map((t) => fromLibTx(t, currency)),
      closing: s.closingBalance ? { date: s.closingBalance.date ? `${s.closingBalance.date.getFullYear()}-${String(s.closingBalance.date.getMonth() + 1).padStart(2, '0')}-${String(s.closingBalance.date.getDate()).padStart(2, '0')}` : '', cents: Math.round(s.closingBalance.value * 100) } : undefined,
    };
  });
}

/** CAMT XML (or a ZIP-free concatenation of them) and MT940 files → statement rows. */
export async function parseStructured(text: string): Promise<ParseResult | null> {
  let kind: ImportKind;
  let statements: CamtStatement[];
  if (isCamt(text)) {
    kind = 'camt';
    // some banks put several documents into one file
    const docs = text.match(/<\?xml[\s\S]*?(?=<\?xml|$)/g) || [text];
    statements = docs.flatMap((d) => parseCamt(d));
  } else if (isMt940(text)) {
    kind = 'mt940';
    statements = await parseMt940(text);
  } else return null;
  const rows = statements.flatMap((s) => {
    const blz = s.iban.startsWith('BLZ:') ? s.iban.slice(4) : undefined;
    return bankTxRows(s.txs, accountIdOf(blz ? undefined : s.iban, blz), s.iban);
  });
  if (!rows.length) throw new Error(tr('В выписке нет ни одной операции за выбранный период.'));
  rows.forEach((r, i) => { r.line = i + 1; });
  return { kind, rows, warnings: [] };
}
