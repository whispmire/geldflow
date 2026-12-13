import type { Budget, Cents, Db, ISODate, MonthKey, Txn } from './types';
import { HALF } from './types';
import { buildLedger, counts, parts, personShare, type LedgerIndex } from './ledger';
import { monthSubscriptions, monthlyCost } from './subscriptions';
import { addMonths, daysInMonth, groupBy, median, money, monthOf, prettyPayee, squash, todayISO } from './util';

export interface Filter {
  owner?: string; // person id → includes their share of 'half'
  category?: string;
  account?: string;
}

/** Signed amount of a txn for a filter (expense negative). */
export function amountFor(db: Db, t: Txn, f: Filter = {}): Cents {
  if (!counts(t)) return 0;
  if (f.account && t.account !== f.account) return 0;
  const people = db.people.map((p) => p.id);
  let s = 0;
  for (const p of parts(t)) {
    if (f.category && p.category !== f.category) continue;
    if (f.owner) {
      if (p.owner === f.owner) s += p.amount;
      else if (p.owner === HALF && people.includes(f.owner)) s += personShare(p, f.owner, people);
    } else s += p.amount;
  }
  return s;
}

export function kindOf(db: Db) {
  const m = new Map(db.categories.map((c) => [c.id, c]));
  return (id: string) => m.get(id);
}

export interface MonthStat {
  month: MonthKey;
  income: Cents;
  expense: Cents;
  fixed: Cents;
  optional: Cents;
  savings: Cents;
  byCat: Map<string, Cents>; // positive expense per category
}

export function monthStats(db: Db, months: MonthKey[], f: Filter = {}): MonthStat[] {
  const cat = kindOf(db);
  const people = db.people.map((p) => p.id);
  const byMonth = groupBy(db.txns.filter(counts), (t) => monthOf(t.date));
  return months.map((m) => {
    const st: MonthStat = { month: m, income: 0, expense: 0, fixed: 0, optional: 0, savings: 0, byCat: new Map() };
    for (const t of byMonth.get(m) || []) {
      if (f.account && t.account !== f.account) continue;
      for (const p of parts(t)) {
        let a = p.amount;
        if (f.owner) {
          if (p.owner === HALF && people.includes(f.owner)) a = personShare(p, f.owner, people);
          else if (p.owner !== f.owner) continue;
        }
        if (f.category && p.category !== f.category) continue;
        const c = cat(p.category);
        if (!c) continue;
        if (c.kind === 'income') { st.income += a; continue; }
        if (c.kind === 'savings') { st.savings -= a; continue; }
        st.expense -= a;
        st.byCat.set(c.id, (st.byCat.get(c.id) || 0) - a);
        if (c.kind === 'fixed') st.fixed -= a;
        else if (c.optional) st.optional -= a;
      }
    }
    return st;
  });
}

export interface Forecast {
  balanceNow: Cents;
  endOfMonth: Cents;
  remainingFixed: Cents;
  variablePerDay: Cents;
  daysLeft: number;
  available: Cents; // after obligations
  obligationsOut: Cents;
  expectedIn: Cents;
  reserve: Cents;
  safePerDay: Cents;
  series: { day: number; actual?: Cents; forecast?: Cents }[];
}

/** Forecast to the end of the current (or given) month. */
export function forecast(db: Db, led: LedgerIndex = buildLedger(db), today: ISODate = todayISO()): Forecast {
  const month = monthOf(today);
  const s = led.summaries.get(month);
  const dim = daysInMonth(month);
  const day = +today.slice(8, 10);
  const start = s?.start ?? 0;
  // balance until today
  let bal = start;
  const series: Forecast['series'] = [];
  for (let d = 1; d <= dim; d++) {
    if (d <= day) { bal += s?.byDay.get(d) || 0; series.push({ day: d, actual: bal }); }
  }
  const balanceNow = bal;
  // average variable spending per day over the last 3 complete months (excluding fixed/savings/income)
  const prev = [1, 2, 3].map((i) => addMonths(month, -i));
  const stats = monthStats(db, prev);
  const variable = stats.filter((x) => x.expense > 0).map((x) => (x.expense - x.fixed) / daysInMonth(x.month));
  const variablePerDay = Math.round(median(variable)) || 0;
  // spent so far this month on variable — if above pace, use the actual pace
  const cur = monthStats(db, [month])[0];
  const curPace = day > 3 ? (cur.expense - cur.fixed) / day : 0;
  const pace = Math.round(Math.max(variablePerDay * 0.85, Math.min(curPace, variablePerDay * 1.6)) || variablePerDay);
  const subs = monthSubscriptions(db, month, today);
  const remainingFixed = subs.filter((x) => x.state === 'upcoming' || x.state === 'overdue').reduce((a, x) => a + x.sub.amount, 0);
  const daysLeft = dim - day;
  const endOfMonth = balanceNow - remainingFixed - pace * daysLeft;
  let f = balanceNow;
  const upcomingByDay = new Map<number, Cents>();
  for (const x of subs) if (x.state === 'upcoming' || x.state === 'overdue') {
    const d = Math.max(day + 1, +x.due.slice(8, 10));
    upcomingByDay.set(Math.min(d, dim), (upcomingByDay.get(Math.min(d, dim)) || 0) + x.sub.amount);
  }
  for (let d = day + 1; d <= dim; d++) {
    f -= pace + (upcomingByDay.get(d) || 0);
    series.push({ day: d, forecast: f });
  }
  if (series[day - 1]) series[day - 1].forecast = balanceNow;
  const open = db.obligations.filter((o) => o.status === 'open');
  const obligationsOut = open.filter((o) => o.amount < 0).reduce((a, o) => a + (-(o.amount - o.settled)), 0);
  const expectedIn = open.filter((o) => o.amount > 0).reduce((a, o) => a + (o.amount - o.settled), 0);
  const reserve = db.settings.reserve || 0;
  const available = balanceNow - remainingFixed - obligationsOut - reserve;
  const safePerDay = daysLeft > 0 ? Math.max(0, Math.floor((available) / (daysLeft + 1))) : Math.max(0, available);
  return { balanceNow, endOfMonth, remainingFixed, variablePerDay: pace, daysLeft, available, obligationsOut, expectedIn, reserve, safePerDay, series };
}

export interface Anomaly {
  txn: Txn;
  reason: string;
  score: number;
}

/** Unusual expenses: far above the usual level of the category or merchant. */
export function anomalies(db: Db, months: MonthKey[]): Anomaly[] {
  const set = new Set(months);
  const out: Anomaly[] = [];
  const hist = db.txns.filter((t) => counts(t) && t.amount < 0 && db.categories.find((c) => c.id === t.category)?.kind === 'expense');
  const byCat = groupBy(hist, (t) => t.category);
  const byPayee = groupBy(hist, (t) => squash(t.payee));
  const big = db.settings.bigExpense || 15000;
  for (const t of hist) {
    if (!set.has(monthOf(t.date))) continue;
    const a = -t.amount;
    const others = (byPayee.get(squash(t.payee)) || []).filter((x) => x !== t).map((x) => -x.amount);
    const cats = (byCat.get(t.category) || []).filter((x) => x !== t).map((x) => -x.amount);
    const pm = median(others), cm = median(cats);
    if (others.length >= 3 && a > pm * 2.5 && a - pm > 2000) out.push({ txn: t, reason: `в ${(a / pm).toFixed(1)} раза больше обычного у «${prettyPayee(t.payee)}» (обычно ${money(pm)})`, score: a / pm });
    else if (cats.length >= 8 && a > cm * 6 && a > big) out.push({ txn: t, reason: `крупная покупка: обычно в этой категории ~${money(cm)}`, score: a / cm });
    else if (a >= big * 2 && !others.length) out.push({ txn: t, reason: `крупный разовый расход`, score: a / big });
  }
  return out.sort((x, y) => y.score - x.score).slice(0, 12);
}

export interface BudgetState {
  budget: Budget;
  spent: Cents;
  limit: Cents;
  ratio: number;
  projected: Cents;
}

export function budgetStates(db: Db, month: MonthKey, today = todayISO()): BudgetState[] {
  const stat = monthStats(db, [month])[0];
  const dim = daysInMonth(month);
  const elapsed = month === monthOf(today) ? Math.max(1, +today.slice(8, 10)) : month < monthOf(today) ? dim : 0;
  return db.budgets.map((b) => {
    let spent: Cents;
    if (b.owner) {
      spent = -monthStats(db, [month], { owner: b.owner, category: b.category === '*' ? undefined : b.category })[0].expense * -1;
    } else spent = b.category === '*' ? stat.expense : stat.byCat.get(b.category) || 0;
    const projected = elapsed ? Math.round((spent / elapsed) * dim) : 0;
    return { budget: b, spent, limit: b.limit, ratio: b.limit ? spent / b.limit : 0, projected };
  });
}

export function topPayees(db: Db, months: MonthKey[], f: Filter = {}, n = 10) {
  const set = new Set(months);
  const m = new Map<string, { name: string; total: Cents; count: number }>();
  for (const t of db.txns) {
    if (!set.has(monthOf(t.date))) continue;
    const a = amountFor(db, t, f);
    if (a >= 0) continue;
    const c = db.categories.find((x) => x.id === t.category);
    if (!c || c.kind === 'savings' || c.kind === 'income') continue;
    if (!t.payee || /^запись из excel$/i.test(t.payee)) continue;
    const k = squash(t.payee) || 'other';
    const r = m.get(k) || { name: prettyPayee(t.payee), total: 0, count: 0 };
    r.total -= a; r.count++;
    m.set(k, r);
  }
  return [...m.values()].sort((a, b) => b.total - a.total).slice(0, n);
}

export interface Tip { icon: string; title: string; body: string; tone: 'good' | 'warn' | 'info' }

/** Rule-based personal recommendations. */
export function recommendations(db: Db, today = todayISO()): Tip[] {
  const tips: Tip[] = [];
  const month = monthOf(today);
  const prev = [1, 2, 3].map((i) => addMonths(month, -i));
  const stats = monthStats(db, prev);
  const avgIncome = median(stats.map((s) => s.income));
  const avgExpense = median(stats.map((s) => s.expense));
  if (avgIncome > 0) {
    const rate = (avgIncome - avgExpense) / avgIncome;
    if (rate < 0) tips.push({ icon: 'alert', tone: 'warn', title: 'Расходы выше доходов', body: `За последние 3 месяца в среднем тратится на ${money(avgExpense - avgIncome)} больше, чем поступает. Начните с необязательных категорий.` });
    else if (rate < 0.1) tips.push({ icon: 'piggy', tone: 'info', title: 'Небольшой запас', body: `Остаётся около ${Math.round(rate * 100)}% дохода. Цель — 10–20%: можно настроить автоматический перевод в копилку.` });
    else tips.push({ icon: 'check', tone: 'good', title: 'Хороший запас', body: `В среднем остаётся ${Math.round(rate * 100)}% дохода (${money(avgIncome - avgExpense)} в месяц).` });
  }
  // growing categories
  const cur = monthStats(db, [month])[0];
  const dayFrac = +today.slice(8, 10) / daysInMonth(month);
  for (const c of db.categories.filter((c) => c.kind === 'expense')) {
    const hist = median(stats.map((s) => s.byCat.get(c.id) || 0));
    const now = cur.byCat.get(c.id) || 0;
    if (hist > 3000 && dayFrac > 0.25 && now / dayFrac > hist * 1.4 && now > hist * 0.8) {
      tips.push({ icon: 'trend', tone: 'warn', title: `«${c.name}» растут`, body: `Уже ${money(now)} при обычных ${money(hist)} за месяц. При таком темпе выйдет ~${money(Math.round(now / dayFrac))}.` });
    }
  }
  // subscriptions
  const subsMonth = db.subscriptions.filter((s) => s.active).reduce((a, s) => a + monthlyCost(s), 0);
  if (avgIncome > 0 && subsMonth > avgIncome * 0.15) tips.push({ icon: 'repeat', tone: 'info', title: 'Много регулярных платежей', body: `Подписки и договоры — ${money(subsMonth)} в месяц (${Math.round((subsMonth / avgIncome) * 100)}% дохода). Проверьте, всеми ли вы пользуетесь.` });
  for (const s of db.subscriptions) {
    const h = s.history;
    if (h.length >= 2 && h[h.length - 1].amount > h[h.length - 2].amount && h[h.length - 1].date >= addMonths(month, -2)) {
      tips.push({ icon: 'trend', tone: 'warn', title: `${s.name} подорожал`, body: `С ${money(h[h.length - 2].amount)} до ${money(h[h.length - 1].amount)}. Это ${money((h[h.length - 1].amount - h[h.length - 2].amount) * 12)} в год.` });
    }
  }
  // unknown owners
  const unknown = db.txns.filter((t) => t.owner === 'unknown' && t.amount < 0 && !t.excluded && t.date >= addMonths(month, -2) + '-01').length;
  if (unknown >= 5) tips.push({ icon: 'users', tone: 'info', title: `${unknown} расходов без владельца`, body: 'Назначьте владельца один раз — GeldFlow запомнит магазин и будет делать это сам.' });
  // goals
  for (const g of db.goals) {
    if (g.deadline && g.saved < g.target) {
      const monthsLeft = Math.max(1, (+g.deadline.slice(0, 4) - +today.slice(0, 4)) * 12 + (+g.deadline.slice(5, 7) - +today.slice(5, 7)));
      tips.push({ icon: 'target', tone: 'info', title: `Цель «${g.name}»`, body: `Чтобы успеть, откладывайте ${money(Math.ceil((g.target - g.saved) / monthsLeft))} в месяц.` });
    }
  }
  const optional = median(stats.map((s) => s.optional));
  if (optional > 0 && avgIncome > 0 && optional > avgIncome * 0.3) tips.push({ icon: 'bag', tone: 'info', title: 'Необязательные расходы', body: `В среднем ${money(optional)} в месяц уходит на необязательное. Сокращение на 15% даст ${money(Math.round(optional * 0.15 * 12))} в год.` });
  return tips.slice(0, 8);
}
