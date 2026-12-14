// Money parsing, dates, ledger shares, subscriptions and forecast.
import { describe, expect, it } from 'vitest';
import { addMonths, money, parseCents, parseDate, prettyPayee } from '../src/shared/util';
import { personShare, buildLedger } from '../src/shared/ledger';
import { detectSubscriptions, monthSubscriptions } from '../src/shared/subscriptions';
import { forecast, monthStats } from '../src/shared/analytics';
import { emptyDb } from '../src/shared/defaults';
import { newTxn, splitTxn, undo } from '../src/shared/ops';
import type { Db } from '../src/shared/types';

describe('money and dates', () => {
  it('parses German, English and signed amounts', () => {
    expect(parseCents('1.234,56')).toBe(123456);
    expect(parseCents('-12,5')).toBe(-1250);
    expect(parseCents('12,50 S')).toBe(-1250);
    expect(parseCents('€ 7')).toBe(700);
    expect(parseCents('(3,00)')).toBe(-300);
    expect(parseCents('abc')).toBeNull();
    expect(parseCents('')).toBeNull();
  });

  it('parses dates in all statement styles', () => {
    expect(parseDate('03.03.26')).toBe('2026-03-03');
    expect(parseDate('2026-03-04 10:11:12')).toBe('2026-03-04');
    expect(parseDate('03/04/2026', true)).toBe('2026-03-04');
    expect(parseDate('5.3.', false, 2026)).toBe('2026-03-05');
    expect(parseDate('31.02.2026')).toBe('');
  });

  it('formats money in Russian style and moves months', () => {
    expect(money(123456).replace(/\s/g, ' ')).toMatch(/1 234,56/);
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
  });

  it('cleans payee names from statement noise', () => {
    expect(prettyPayee('Kartenzahlung bei REWE MARKT GMBH')).toBe('Rewe Markt');
    expect(prettyPayee('Muster Versicherung AG // Vertrag 1')).toBe('Muster Versicherung');
  });
});

const couple = (): Db => {
  const db = emptyDb('');
  db.people = [{ id: 'a', name: 'A', short: 'A', color: '#111' }, { id: 'b', name: 'B', short: 'B', color: '#222' }];
  db.opening = { date: '2026-01-01', amount: 0 };
  return db;
};

describe('ledger', () => {
  it('splits "half" fairly, including odd cents', () => {
    const p = { amount: -1001, owner: 'half' };
    expect(personShare(p, 'a', ['a', 'b']) + personShare(p, 'b', ['a', 'b'])).toBe(-1001);
    expect(personShare({ amount: -500, owner: 'a' }, 'b', ['a', 'b'])).toBe(0);
  });

  it('carries balances from month to month and ignores excluded rows', () => {
    const db = couple();
    db.opening = { date: '2026-01-01', amount: 10000 };
    db.txns.push(newTxn({ date: '2026-01-10', amount: -2500, payee: 'x', memo: '', category: 'food', owner: 'a', account: 'cash', source: 'manual' }));
    db.txns.push(newTxn({ date: '2026-02-10', amount: -1000, payee: 'y', memo: '', category: 'food', owner: 'a', account: 'cash', source: 'manual' }));
    db.txns.push(newTxn({ date: '2026-02-11', amount: -9999, payee: 'dup', memo: '', category: 'food', owner: 'a', account: 'cash', source: 'manual', excluded: true }));
    const led = buildLedger(db);
    expect(led.summaries.get('2026-01')!.end).toBe(7500);
    expect(led.summaries.get('2026-02')!.start).toBe(7500);
    expect(led.summaries.get('2026-02')!.end).toBe(6500);
  });

  it('splits keep the total and can be undone', () => {
    const db = couple();
    const t = newTxn({ date: '2026-01-10', amount: -3000, payee: 'Markt', memo: '', category: 'food', owner: 'a', account: 'cash', source: 'manual' });
    db.txns.push(t);
    splitTxn(db, t.id, [{ amount: -2000, category: 'food', owner: 'a' }, { amount: -1000, category: 'home', owner: 'b' }]);
    const st = monthStats(db, ['2026-01']);
    expect(st[0].expense).toBe(3000);
    undo(db);
    expect(db.txns[0].splits).toBeFalsy();
  });
});

describe('subscriptions and forecast', () => {
  it('detects a monthly subscription from three charges', () => {
    const db = couple();
    for (const m of ['2026-01', '2026-02', '2026-03']) db.txns.push(newTxn({ date: m + '-07', amount: -999, payee: 'Streamingdienst', memo: '', category: 'fixed', owner: 'a', account: 'cash', source: 'import' }));
    const subs = detectSubscriptions(db);
    expect(subs).toHaveLength(1);
    expect(subs[0]).toMatchObject({ cycle: 'month', amount: 999, day: 7 });
    db.subscriptions = subs.map((s) => ({ ...s, active: true })); // the test months are in the past
    const april = monthSubscriptions(db, '2026-04', '2026-04-02');
    expect(april[0].state).toBe('upcoming');
  });

  it('forecast counts upcoming subscriptions', () => {
    const db = couple();
    db.opening = { date: '2026-04-01', amount: 50000 };
    db.subscriptions = [{ id: 's', name: 'Miete', match: '/miete/', amount: 80000, cycle: 'month', day: 28, owner: 'shared', category: 'fixed', active: true, history: [], auto: false, confirmed: true }];
    const f = forecast(db, buildLedger(db), '2026-04-10');
    expect(f.endOfMonth).toBeLessThan(0);
  });
});
