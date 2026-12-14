// Statement formats of German banks (synthetic files, no personal data).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { cardOf, detectBank, parseStatementFile } from '../src/main/importers/statements';
import { buildPreview } from '../src/shared/matching';
import { commitImport } from '../src/shared/ops';
import { emptyDb } from '../src/shared/defaults';

const fx = (n: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', n)));
const parse = (n: string) => parseStatementFile(n, fx(n));
const active = (n: string) => parse(n).rows.filter((r) => !r.skip);

describe('bank CSV formats', () => {
  it('DKB: payee depends on direction, amounts in "Betrag (€)"', () => {
    const r = parse('dkb.csv');
    expect(r.kind).toBe('bank-csv');
    expect(r.rows.map((x) => x.account)).toEqual(['dkb', 'dkb', 'dkb']);
    expect(r.rows.map((x) => x.amount)).toEqual([-2345, 210000, -6500]);
    expect(r.rows[0].payee).toBe('TESTMARKT BERLIN');
    expect(r.rows[1].payee).toBe('Beispiel GmbH');
    expect(r.rows[0].card).toBe('4321');
  });

  it('ING: preamble skipped, "Auftraggeber/Empfänger" is the payee', () => {
    const r = parse('ing.csv');
    expect(r.rows[0].account).toBe('ing');
    expect(r.rows.map((x) => [x.date, x.amount, x.payee])).toEqual([
      ['2026-03-03', -345, 'Beispielbäckerei'],
      ['2026-03-04', -80000, 'Hausverwaltung Muster'],
      ['2026-03-10', 25500, 'Familienkasse'],
    ]);
  });

  it('N26: ISO dates and dot decimals', () => {
    const r = parse('n26.csv');
    expect(r.rows[0].account).toBe('n26');
    expect(r.rows.map((x) => x.amount)).toEqual([-999, 1500, -123450]);
    expect(r.rows[2].date).toBe('2026-03-04');
  });

  it('Volksbank: not mistaken for Sparkasse', () => {
    const r = parse('volksbank.csv');
    expect(r.kind).toBe('bank-csv');
    expect(r.rows[0]).toMatchObject({ account: 'volksbank', amount: -1280, payee: 'APOTHEKE AM MARKT' });
  });

  it('comdirect: payee taken from the booking text', () => {
    const r = parse('comdirect.csv');
    expect(r.rows.map((x) => x.payee)).toEqual(['Drogeriemarkt Muster', 'Muster Anna']);
    expect(r.rows.map((x) => x.amount)).toEqual([-1995, -5000]);
  });

  it('Revolut: completed date, reverted payments skipped', () => {
    const r = parse('revolut.csv');
    expect(r.rows[0]).toMatchObject({ account: 'revolut', date: '2026-03-03', amount: -450, payee: 'Cafe Muster' });
    expect(r.rows.find((x) => x.payee === 'Kino Muster')?.skip).toBeTruthy();
  });

  it('Deutsche Bank: separate Soll / Haben columns', () => {
    const r = parse('deutschebank.csv');
    expect(r.rows.map((x) => [x.account, x.amount])).toEqual([['deutschebank', -2990], ['deutschebank', 180000]]);
  });

  it('rejects files that are not statements with a clear message', () => {
    expect(() => parse('unknown.csv')).toThrow(/CSV/);
  });

  it('Sparkasse CSV keeps its own parser', () => {
    expect(parse('sparkasse.csv').kind).toBe('sparkasse-csv');
  });

  it('detects banks by header or text', () => {
    expect(detectBank(['Name Zahlungsbeteiligter'], '', '')).toBe('volksbank');
    expect(detectBank(['Datum'], 'Kontoauszug der Commerzbank AG', '')).toBe('commerzbank');
    expect(detectBank(['Datum'], '', 'Umsaetze_Postbank.csv')).toBe('postbank');
    expect(detectBank(['Datum'], 'irgendwas', 'x.csv')).toBe('other');
  });

  it('reads card numbers in different notations', () => {
    expect(cardOf('2026-03-02 Debitk.15 Visa Debit')).toBe('15');
    expect(cardOf('Kartenzahlung Karte ****4321')).toBe('4321');
    expect(cardOf('Gehalt März')).toBeUndefined();
  });
});

describe('importing other banks', () => {
  it('creates the bank account on first import and categorizes', () => {
    const db = emptyDb('');
    const p = parse('ing.csv');
    commitImport(db, buildPreview(db, p.rows, { fileName: 'ing.csv', kind: p.kind, hash: 'h1' }), {});
    expect(db.accounts.some((a) => a.id === 'ing' && a.name === 'ING')).toBe(true);
    expect(db.txns.find((t) => t.amount === -80000)!.category).toBe('fixed');
    expect(db.txns.find((t) => t.amount === 25500)!.category).toBe('income');
  });

  it('importing the same file twice adds nothing', () => {
    const db = emptyDb('');
    for (const i of [1, 2]) {
      const p = parse('dkb.csv');
      commitImport(db, buildPreview(db, p.rows, { fileName: 'dkb.csv', kind: p.kind, hash: 'h' + i }), {});
    }
    expect(db.txns).toHaveLength(3);
  });

  it('every row of every fixture has a valid date and non-zero amount', () => {
    for (const f of ['dkb.csv', 'ing.csv', 'n26.csv', 'volksbank.csv', 'comdirect.csv', 'revolut.csv', 'deutschebank.csv']) {
      for (const r of active(f)) {
        expect(r.date, f).toMatch(/^2026-03-\d\d$/);
        expect(r.amount, f).not.toBe(0);
        expect(r.extId, f).toBeTruthy();
      }
    }
  });
});
