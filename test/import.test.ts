// End-to-end checks of the import pipeline on synthetic statements (no personal data).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { parseStatementFile } from '../src/main/importers/statements';
import { buildPreview } from '../src/shared/matching';
import { commitImport, undo, redo, updateTxns, applyRulesToHistory } from '../src/shared/ops';
import { emptyDb } from '../src/shared/defaults';
import { buildLedger } from '../src/shared/ledger';
import { assignCard, setupHousehold } from '../src/shared/household';
import type { Db } from '../src/shared/types';

const fx = (n: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', n)));

function fresh(): Db {
  const db = emptyDb('');
  db.opening = { date: '2026-03-01', amount: 100000 };
  return db;
}

function importFile(db: Db, name: string) {
  const parsed = parseStatementFile(name, fx(name));
  const preview = buildPreview(db, parsed.rows, { fileName: name, kind: parsed.kind, hash: 'h-' + name });
  commitImport(db, preview, {});
  return { parsed, preview };
}

describe('statement parsing', () => {
  it('reads Sparkasse CSV with cards and signs', () => {
    const r = parseStatementFile('sparkasse.csv', fx('sparkasse.csv'));
    expect(r.kind).toBe('sparkasse-csv');
    expect(r.rows).toHaveLength(4);
    expect(r.rows[0]).toMatchObject({ date: '2026-03-03', amount: -2345, card: '15', account: 'sparkasse' });
    expect(r.rows[3].amount).toBe(150000);
  });

  it('reads PayPal CSV and skips service movements', () => {
    const r = parseStatementFile('paypal.csv', fx('paypal.csv'));
    expect(r.kind).toBe('paypal-csv');
    const active = r.rows.filter((x) => !x.skip);
    expect(active.map((x) => x.amount)).toEqual([-4999, -999, 2000]);
    expect(r.rows.find((x) => x.amount === 4999)?.skip).toBeTruthy();
  });
});

describe('import pipeline', () => {
  it('assigns owners by card', () => {
    const db = fresh();
    setupHousehold(db, { people: [{ name: 'Anna' }, { name: 'Ben' }], banks: ['sparkasse'] });
    assignCard(db, '15', 'anna', 'sparkasse');
    assignCard(db, '0', 'ben', 'sparkasse');
    importFile(db, 'sparkasse.csv');
    const byAmount = (a: number) => db.txns.find((t) => t.amount === a)!;
    expect(byAmount(-2345).owner).toBe('anna');
    expect(byAmount(-1290).owner).toBe('ben');
  });

  it('does not double-count a PayPal purchase debited from the bank', () => {
    const db = fresh();
    importFile(db, 'paypal.csv');
    importFile(db, 'sparkasse.csv');
    const counted = db.txns.filter((t) => t.amount === -4999 && !t.excluded);
    expect(counted).toHaveLength(1);
    expect(counted[0].account).toBe('paypal');
  });

  it('ignores a statement imported twice', () => {
    const db = fresh();
    importFile(db, 'sparkasse.csv');
    const n = db.txns.length;
    const { preview } = importFile(db, 'sparkasse.csv');
    expect(db.txns.length).toBe(n);
    expect(preview.candidates.every((c) => !c.accept)).toBe(true);
  });

  it('links a refund to its purchase', () => {
    const db = fresh();
    importFile(db, 'paypal.csv');
    const refund = db.txns.find((t) => t.amount === 2000)!;
    const purchase = db.txns.find((t) => t.amount === -4999)!;
    expect(refund.category).toBe(purchase.category);
  });

  it('keeps the balance consistent', () => {
    const db = fresh();
    importFile(db, 'paypal.csv');
    importFile(db, 'sparkasse.csv');
    const led = buildLedger(db);
    const s = led.summaries.get('2026-03')!;
    const expected = 100000 + db.txns.filter((t) => !t.excluded).reduce((a, t) => a + t.amount, 0);
    expect(s.end).toBe(expected);
    expect(s.start).toBe(100000);
  });
});

describe('editing', () => {
  it('learns from a correction and undoes/redoes it', () => {
    const db = fresh();
    importFile(db, 'sparkasse.csv');
    const t = db.txns.find((x) => x.amount === -2345)!;
    const before = t.category;
    updateTxns(db, [t.id], { category: 'food' }, { learn: true });
    expect(db.txns.find((x) => x.id === t.id)!.category).toBe('food');
    expect(db.rules.some((r) => r.origin === 'learned' && r.setCategory === 'food')).toBe(true);
    undo(db);
    expect(db.txns.find((x) => x.id === t.id)!.category).toBe(before);
    redo(db);
    expect(db.txns.find((x) => x.id === t.id)!.category).toBe('food');
  });

  it('applies rules to history without touching locked txns', () => {
    const db = fresh();
    importFile(db, 'sparkasse.csv');
    const t = db.txns.find((x) => x.amount === -1290)!;
    updateTxns(db, [t.id], { owner: 'shared' }, { learn: false });
    applyRulesToHistory(db, { categories: true, owners: true, onlyUnknown: false });
    expect(db.txns.find((x) => x.id === t.id)!.owner).toBe('shared');
  });
});
