// CAMT (camt.052/053), MT940 and ZIP downloads; bank directory (synthetic files, no personal data).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { parseAny } from '../src/main/importers/any';
import { isCamt, isMt940, parseCamt } from '../src/main/importers/camt';
import { accountIdOf, bankTxRows } from '../src/main/importers/banktx';
import { bankOfBlz, blzOfIban, searchBanks, validIban } from '../src/main/importers/bankdir';
import { buildPreview } from '../src/shared/matching';
import { commitImport } from '../src/shared/ops';
import { emptyDb } from '../src/shared/defaults';

const fx = (n: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', n)));

describe('CAMT', () => {
  it('camt.053: direction, party by direction, purpose lines joined, closing balance', () => {
    const [s] = parseCamt(Buffer.from(fx('camt053.xml')).toString('utf8'));
    expect(s.iban).toBe('DE89370400440532013000');
    expect(s.closing).toEqual({ date: '2026-11-30', cents: 291351 });
    const t = s.txs;
    expect(t.map((x) => x.amount)).toEqual([250000, -5430, -1399, 2000, -1000, -820]);
    expect(t[0]).toMatchObject({ date: '2026-11-28', remoteName: 'Muster Arbeitgeber GmbH', remoteIban: 'DE02120300000000202051', purpose: 'Gehalt November 2026', e2e: 'LOHN-2026-11' });
    expect(t[1]).toMatchObject({ remoteName: 'REWE Markt GmbH', bookingText: 'KARTENZAHLUNG', valueDate: '2026-11-11' });
    expect(t[2]).toMatchObject({ remoteName: 'Netflix International B.V.', purpose: 'Netflix Abo Monat 11', mandate: 'NFX-MANDATE-1' });
    expect(t[3]).toMatchObject({ reversal: true, remoteName: 'Fitnessstudio' });
    expect(t.slice(4).map((x) => x.remoteName)).toEqual(['Stadtwerke', 'Telekom']);
  });

  it('camt.052: pending entry, IBAN with spaces, comma decimals, DtTm booking date', () => {
    const [s] = parseCamt(Buffer.from(fx('camt052-pending.xml')).toString('utf8'));
    expect(s.iban).toBe('DE44622500300000123456');
    expect(s.txs[0]).toMatchObject({ date: '2026-12-01', amount: -750, pending: true, remoteName: 'Baeckerei Sonne' });
  });

  it('detects formats and rejects plain CSV', () => {
    expect(isCamt(Buffer.from(fx('camt053.xml')).toString())).toBe(true);
    expect(isMt940(Buffer.from(fx('sparkasse.sta')).toString())).toBe(true);
    expect(isCamt(Buffer.from(fx('sparkasse.csv')).toString('latin1'))).toBe(false);
    expect(isMt940(Buffer.from(fx('sparkasse.csv')).toString('latin1'))).toBe(false);
  });

  it('parseAny: CAMT file → rows with card, account by BLZ', async () => {
    const r = await parseAny('auszug.xml', fx('camt053.xml'));
    expect(r.kind).toBe('camt');
    expect(r.rows).toHaveLength(6);
    expect(r.rows.every((x) => x.account === 'commerzbank')).toBe(true);
    expect(r.rows.find((x) => x.payee === 'REWE Markt GmbH')?.card).toBe('15');
    expect(new Set(r.rows.map((x) => x.extId)).size).toBe(6);
  });
});

describe('MT940', () => {
  it('Sparkasse .sta: sign, names from ?32, purpose from SVWZ, booking dates', async () => {
    const r = await parseAny('umsaetze.sta', fx('sparkasse.sta'));
    expect(r.kind).toBe('mt940');
    expect(r.rows.map((x) => [x.date, x.amount, x.payee])).toEqual([
      ['2026-11-12', -5430, 'REWE Markt GmbH'],
      ['2026-11-28', 250000, 'Muster Arbeitgeber GmbH'],
      ['2026-11-15', -1399, 'Netflix International B.V.'],
    ]);
    expect(r.rows.every((x) => x.account === 'sparkasse')).toBe(true);
    expect(r.rows[2].memo).toContain('Netflix Abo');
  });
});

describe('ZIP downloads', () => {
  it('reads every statement inside a Sparkasse CAMT archive', async () => {
    const r = await parseAny('camt.zip', fx('camt-sparkasse.zip'));
    expect(r.kind).toBe('camt');
    expect(r.rows).toHaveLength(7);
    expect(r.rows.filter((x) => x.pending)).toHaveLength(1);
    expect(r.rows.find((x) => x.pending)?.account).toBe('sparkasse');
  });
});

describe('import of structured rows', () => {
  it('commits CAMT bookings once; the same file again adds nothing', async () => {
    const db = emptyDb();
    db.setup = { done: true };
    const r = await parseAny('a.xml', fx('camt053.xml'));
    const p1 = buildPreview(db, r.rows, { fileName: 'a.xml', kind: r.kind, hash: 'h1', warnings: [] });
    commitImport(db, p1, {});
    const n = db.txns.length;
    expect(n).toBeGreaterThanOrEqual(5);
    expect(db.accounts.some((a) => a.id === 'commerzbank')).toBe(true);
    const p2 = buildPreview(db, r.rows, { fileName: 'a.xml', kind: r.kind, hash: 'h2', warnings: [] });
    expect(p2.candidates.filter((c) => c.accept)).toHaveLength(0);
  });

  it('stable ids: same booking from MT940 and FinTS gives the same id', () => {
    const tx = { date: '2026-11-15', amount: -1399, remoteName: 'Netflix', purpose: 'Abo', e2e: 'E1', mandate: 'M1' };
    expect(bankTxRows([tx], 'sparkasse', 'DE1')[0].extId).toBe(bankTxRows([{ ...tx, bookingText: 'LASTSCHRIFT' }], 'sparkasse', 'DE1')[0].extId);
  });
});

describe('bank directory', () => {
  it('finds FinTS addresses by BLZ and IBAN, maps old Fiducia hosts to Atruvia', () => {
    expect(bankOfBlz('10010010')?.url).toBe('https://hbci.postbank.de/banking/hbci.do');
    expect(blzOfIban('DE89 3704 0044 0532 0130 00')).toBe('37040044');
    expect(bankOfBlz('62290110')?.url).toBe('https://fints1.atruvia.de/cgi-bin/hbciservlet');
    expect(searchBanks('sparkasse').length).toBeGreaterThan(5);
    expect(searchBanks('6225').some((b) => b.blz === '62250030')).toBe(true);
  });

  it('IBAN checksum and account kind by bank', () => {
    expect(validIban('DE89370400440532013000')).toBe(true);
    expect(validIban('DE89370400440532013001')).toBe(false);
    expect(accountIdOf('DE89370400440532013000')).toBe('commerzbank');
    expect(accountIdOf(undefined, '62250030')).toBe('sparkasse');
    expect(accountIdOf(undefined, '50010517')).toBe('ing');
    expect(accountIdOf(undefined, '99999999')).toBe('other');
  });
});
