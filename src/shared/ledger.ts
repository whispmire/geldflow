import type { Cents, Db, ISODate, MonthKey, OwnerId, Split, Txn } from './types';
import { HALF, SHARED, UNKNOWN } from './types';
import { addMonths, daysInMonth, monthOf, pad, todayISO } from './util';

/** Txns that count for the family balance. */
export const counts = (t: Txn) => !t.excluded;

/** Expand a txn into category/owner parts (splits or the whole txn). */
export function parts(t: Txn): Split[] {
  if (t.splits && t.splits.length) return t.splits;
  return [{ amount: t.amount, category: t.category, owner: t.owner }];
}

/** Share of a part for a given person (handles 'half'). */
export function personShare(p: { amount: Cents; owner: OwnerId }, personId: string, people: string[]): Cents {
  if (p.owner === personId) return p.amount;
  if (p.owner === HALF && people.includes(personId)) {
    const idx = people.indexOf(personId);
    const base = Math.trunc(p.amount / people.length);
    const rest = p.amount - base * people.length;
    return base + (idx < Math.abs(rest) ? Math.sign(rest) : 0);
  }
  return 0;
}

export interface MonthSummary {
  month: MonthKey;
  start: Cents;
  income: Cents;
  expense: Cents; // positive number
  savings: Cents; // positive number moved to savings
  end: Cents;
  byCategory: Map<string, Cents>; // signed sums
  byDay: Map<number, Cents>;
  txns: Txn[];
}

export function sortTxns(a: Txn[]): Txn[] {
  return a.sort((x, y) => x.date.localeCompare(y.date) || x.createdAt.localeCompare(y.createdAt) || x.id.localeCompare(y.id));
}

export interface LedgerIndex {
  months: MonthKey[];
  summaries: Map<MonthKey, MonthSummary>;
  byMonth: Map<MonthKey, Txn[]>;
  first: MonthKey;
  last: MonthKey;
}

/** Build the month-by-month ledger from the opening balance. */
export function buildLedger(db: Db): LedgerIndex {
  const byMonth = new Map<MonthKey, Txn[]>();
  for (const t of db.txns) {
    const m = monthOf(t.date);
    const a = byMonth.get(m);
    if (a) a.push(t); else byMonth.set(m, [t]);
  }
  const openMonth = monthOf(db.opening.date);
  const keys = [...byMonth.keys()].sort();
  const today = monthOf(todayISO());
  const first = keys[0] && keys[0] < openMonth ? keys[0] : openMonth;
  let last = keys.length ? keys[keys.length - 1] : today;
  if (today > last) last = today;
  const months: MonthKey[] = [];
  for (let m = first; m <= last && months.length < 1200; m = addMonths(m, 1)) months.push(m);
  const summaries = new Map<MonthKey, MonthSummary>();
  let balance = 0;
  for (const m of months) {
    if (m === openMonth) balance = db.opening.amount;
    const list = sortTxns(byMonth.get(m) || []);
    const s: MonthSummary = { month: m, start: balance, income: 0, expense: 0, savings: 0, end: balance, byCategory: new Map(), byDay: new Map(), txns: list };
    const kind = new Map(db.categories.map((c) => [c.id, c.kind]));
    for (const t of list) {
      if (!counts(t)) continue;
      // Txns before the opening date are history only (not part of the balance chain).
      if (t.date < db.opening.date) continue;
      for (const p of parts(t)) {
        s.byCategory.set(p.category, (s.byCategory.get(p.category) || 0) + p.amount);
        const k = kind.get(p.category);
        if (k === 'income') s.income += p.amount;
        else if (k === 'savings') s.savings -= p.amount;
        else s.expense -= p.amount;
      }
      const d = +t.date.slice(8, 10);
      s.byDay.set(d, (s.byDay.get(d) || 0) + t.amount);
      balance += t.amount;
    }
    s.end = balance;
    summaries.set(m, s);
  }
  return { months, summaries, byMonth, first, last };
}

/** Running balance at the end of each day of a month. */
export function dailyBalances(s: MonthSummary): Cents[] {
  const n = daysInMonth(s.month);
  const out: Cents[] = [];
  let b = s.start;
  for (let d = 1; d <= n; d++) {
    b += s.byDay.get(d) || 0;
    out.push(b);
  }
  return out;
}

export function balanceOn(led: LedgerIndex, date: ISODate): Cents {
  const s = led.summaries.get(monthOf(date));
  if (!s) return 0;
  const day = +date.slice(8, 10);
  let b = s.start;
  for (let d = 1; d <= day; d++) b += s.byDay.get(d) || 0;
  return b;
}

/** Per-person totals for a set of txns (expenses as positive). */
export function personTotals(db: Db, txns: Txn[]) {
  const people = db.people.map((p) => p.id);
  const res = new Map<string, { spent: Cents; income: Cents }>();
  for (const id of [...people, SHARED, UNKNOWN]) res.set(id, { spent: 0, income: 0 });
  const kind = new Map(db.categories.map((c) => [c.id, c.kind]));
  for (const t of txns) {
    if (!counts(t)) continue;
    for (const p of parts(t)) {
      const k = kind.get(p.category);
      if (k === 'savings') continue;
      const targets = p.owner === HALF ? people : [p.owner];
      for (const who of targets) {
        const share = p.owner === HALF ? personShare(p, who, people) : p.amount;
        const r = res.get(who) || res.get(UNKNOWN)!;
        if (k === 'income') r.income += share; else r.spent -= share;
      }
    }
  }
  return res;
}

export const cell = (date: ISODate) => `${date.slice(0, 7)}-${pad(+date.slice(8, 10))}`;
