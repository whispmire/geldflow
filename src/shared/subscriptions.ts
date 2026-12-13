import type { Cents, Db, ISODate, MonthKey, Subscription, Txn } from './types';
import { KNOWN_SERVICES } from './defaults';
import { ruleMatches } from './rules';
import { addDays, addMonths, daysInMonth, diffDays, groupBy, median, monthOf, pad, prettyPayee, squash, todayISO, uid, words } from './util';

export function subMatches(s: Subscription, t: Txn): boolean {
  if (t.subscriptionId) return t.subscriptionId === s.id;
  if (t.amount >= 0 || t.excluded) return false;
  return ruleMatches({ id: '', name: '', enabled: true, field: 'any', pattern: s.match, origin: 'system', priority: 0, createdAt: '' }, {
    payee: t.payee, memo: t.memo, amount: t.amount, account: t.account,
  });
}

export const cycleMonths = (c: Subscription['cycle']) => (c === 'year' ? 12 : c === 'quarter' ? 3 : 1);
export const monthlyCost = (s: Subscription): Cents => (s.cycle === 'week' ? Math.round((s.amount * 52) / 12) : Math.round(s.amount / cycleMonths(s.cycle)));

/** Charges of the subscription (newest last). */
export function chargesOf(db: Db, s: Subscription): Txn[] {
  return db.txns.filter((t) => !t.excluded && t.amount < 0 && (t.subscriptionId === s.id || (!t.subscriptionId && subMatches(s, t)))).sort((a, b) => a.date.localeCompare(b.date));
}

export function dueDate(s: Subscription, month: MonthKey): ISODate {
  return `${month}-${pad(Math.min(Math.max(1, s.day), daysInMonth(month)))}`;
}

/** Is the subscription due in this month according to its cycle? */
export function dueInMonth(db: Db, s: Subscription, month: MonthKey): boolean {
  if (!s.active) return false;
  if (s.start && month < s.start) return false;
  if (s.end && month > monthOf(s.end)) return false;
  const k = cycleMonths(s.cycle);
  if (k === 1) return true;
  const last = chargesOf(db, s).at(-1);
  const anchor = last ? monthOf(last.date) : s.start || month;
  const diff = (+month.slice(0, 4) - +anchor.slice(0, 4)) * 12 + (+month.slice(5, 7) - +anchor.slice(5, 7));
  return diff % k === 0;
}

export interface SubStatus {
  sub: Subscription;
  paid?: Txn; // charge in this month
  due: ISODate;
  state: 'paid' | 'upcoming' | 'overdue' | 'not-due';
  lastAmount?: Cents;
  increase?: Cents; // vs previous price
}

export function monthSubscriptions(db: Db, month: MonthKey, today = todayISO()): SubStatus[] {
  const out: SubStatus[] = [];
  for (const s of db.subscriptions) {
    if (!s.active && !chargesOf(db, s).some((t) => monthOf(t.date) === month)) continue;
    const charges = chargesOf(db, s);
    const paid = charges.find((t) => monthOf(t.date) === month);
    if (!paid && ((s.start && month < s.start) || (s.end && month > monthOf(s.end)))) continue;
    const due = paid ? paid.date : dueDate(s, month);
    const isDue = dueInMonth(db, s, month);
    let state: SubStatus['state'] = paid ? 'paid' : !isDue ? 'not-due' : due < today ? 'overdue' : 'upcoming';
    if (state === 'overdue' && diffDays(due, today) <= 3) state = 'upcoming';
    const hist = s.history;
    const increase = hist.length >= 2 && hist[hist.length - 1].amount > hist[hist.length - 2].amount ? hist[hist.length - 1].amount - hist[hist.length - 2].amount : undefined;
    out.push({ sub: s, paid, due, state, lastAmount: paid ? -paid.amount : s.amount, increase });
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

export function nextCharge(db: Db, s: Subscription, today = todayISO()): ISODate | undefined {
  if (!s.active) return undefined;
  for (let i = 0; i < 13; i++) {
    const m = addMonths(monthOf(today), i);
    if (!dueInMonth(db, s, m)) continue;
    const d = dueDate(s, m);
    const paid = chargesOf(db, s).some((t) => monthOf(t.date) === m);
    if (!paid && d >= addDays(today, -3)) return d;
  }
  return undefined;
}

/** Rebuild price history from charges. */
export function priceHistory(db: Db, s: Subscription): { date: ISODate; amount: Cents }[] {
  const pts: { date: ISODate; amount: Cents }[] = [];
  for (const t of chargesOf(db, s)) {
    const a = -t.amount;
    if (!pts.length || pts[pts.length - 1].amount !== a) pts.push({ date: t.date, amount: a });
  }
  return pts;
}

/**
 * Detect recurring payments. Groups outflows by payee; a series with ≥3 charges
 * (or ≥2 for known services / fixed category) spaced like a monthly/quarterly/yearly
 * cycle with stable amounts becomes a subscription candidate.
 */
export function detectSubscriptions(db: Db): Subscription[] {
  const existing = db.subscriptions;
  const known = (t: Txn) => KNOWN_SERVICES.find((k) => ruleMatches({ id: '', name: '', enabled: true, field: 'any', pattern: k.match, origin: 'system', priority: 0, createdAt: '' }, { payee: t.payee, memo: t.memo, amount: t.amount, account: t.account }));
  const out: Subscription[] = [];
  const pool = db.txns.filter((t) => t.amount < 0 && !t.excluded && !existing.some((s) => subMatches(s, t)));
  const groups = groupBy(pool, (t) => {
    const k = known(t);
    return k ? 'k:' + k.name : 'p:' + squash(t.payee);
  });
  for (const [key, list] of groups) {
    if (key.length < 5) continue;
    list.sort((a, b) => a.date.localeCompare(b.date));
    const k = key.startsWith('k:') ? KNOWN_SERVICES.find((x) => 'k:' + x.name === key) : undefined;
    const fixed = list.filter((t) => t.category === 'fixed').length >= list.length / 2;
    // collapse multiple charges in the same month (keep last)
    const byMonth = new Map<string, Txn>();
    for (const t of list) byMonth.set(monthOf(t.date), t);
    const series = [...byMonth.values()];
    if (series.length < (k || fixed ? 2 : 3)) continue;
    const gaps: number[] = [];
    for (let i = 1; i < series.length; i++) gaps.push(diffDays(series[i - 1].date, series[i].date));
    const g = median(gaps);
    const cycle: Subscription['cycle'] | null = g >= 24 && g <= 38 ? 'month' : g >= 80 && g <= 100 ? 'quarter' : g >= 340 && g <= 390 ? 'year' : null;
    if (!cycle) continue;
    const amounts = series.map((t) => -t.amount);
    const med = median(amounts);
    const stable = amounts.filter((a) => Math.abs(a - med) <= Math.max(150, med * 0.2)).length / amounts.length;
    if (stable < 0.7 && !k) continue;
    const last = series[series.length - 1];
    // inactive if the last charge is much older than one cycle
    const silent = diffDays(last.date, todayISO()) > g * 1.8 + 10;
    const name = k?.name || prettyPayee(last.payee);
    const s: Subscription = {
      id: uid('sub-'),
      name,
      match: k?.match || '/\\b' + words(last.payee).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b/',
      amount: -last.amount,
      cycle,
      day: Math.round(median(series.map((t) => +t.date.slice(8, 10)))),
      owner: last.owner,
      category: last.category,
      account: last.account,
      active: !silent,
      start: monthOf(series[0].date),
      url: k?.url,
      history: [],
      auto: true,
      confirmed: false,
    };
    s.history = priceHistory({ ...db, subscriptions: [] } as Db, { ...s, match: s.match });
    out.push(s);
  }
  return out;
}

/** Total monthly / yearly cost of active subscriptions. */
export function subscriptionTotals(subs: Subscription[]) {
  const active = subs.filter((s) => s.active);
  const month = active.reduce((a, s) => a + monthlyCost(s), 0);
  return { month, year: month * 12, count: active.length };
}
