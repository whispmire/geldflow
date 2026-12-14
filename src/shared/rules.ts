import type { Db, OwnerId, RawRow, Rule, Txn } from './types';
import { UNKNOWN } from './types';
import { clean, prettyPayee, squash, uid, words, nowIso, escapeRegex } from './util';
import { t as tr } from './i18n';

const reCache = new Map<string, RegExp | null>();

function compile(pattern: string): RegExp | null {
  if (reCache.has(pattern)) return reCache.get(pattern)!;
  let re: RegExp | null = null;
  const m = pattern.match(/^\/(.*)\/([a-z]*)$/s);
  if (m) {
    try { re = new RegExp(m[1], m[2].includes('i') ? m[2] : m[2] + 'i'); } catch { re = null; }
  }
  reCache.set(pattern, re);
  return re;
}

export interface MatchInput {
  payee: string;
  memo: string;
  type?: string;
  amount: number;
  account: string;
  card?: string;
}

export function textOf(x: MatchInput, field: Rule['field'] = 'any'): string {
  if (field === 'payee') return words(x.payee);
  if (field === 'memo') return words(x.memo);
  return words([x.payee, x.memo, x.type].filter(Boolean).join(' '));
}

export function ruleMatches(r: Rule, x: MatchInput): boolean {
  if (!r.enabled) return false;
  if (r.sign === 'in' && x.amount <= 0) return false;
  if (r.sign === 'out' && x.amount >= 0) return false;
  const abs = Math.abs(x.amount);
  if (r.amountMin != null && abs < r.amountMin) return false;
  if (r.amountMax != null && abs > r.amountMax) return false;
  if (r.account && r.account !== x.account) return false;
  if (r.card && r.card !== (x.card || '')) return false;
  if (!r.pattern) return !!(r.account || r.card);
  const re = compile(r.pattern);
  const text = textOf(x, r.field);
  if (re) return re.test(text);
  const needle = squash(r.pattern);
  return needle.length > 0 && squash(text).includes(needle);
}

export const REFUND_RE = /ruckzahlung|rueckzahlung|ruckerstatt|rueckerstatt|erstattung|refund|retoure|gutschrift zu|gutschrift.*kauf|ruckbuchung|rueckbuchung|reversal|storno|stornierung|zuruck|zurueck/;
export const INCOME_RE = /gehalt|lohn|kindergeld|familienkasse|bundesagentur|arbeitsagentur|jobcenter|rente|salary|ausbildungsverg|honorar|pflegegeld|elterngeld|wohngeld|zinsen/;

export interface Classification {
  category: string;
  owner: OwnerId;
  payee: string;
  confidence: number;
  why: string;
  exclude?: boolean;
  review?: string;
  ruleIds: string[];
}

function sortedRules(db: Db): Rule[] {
  const order = { user: 2, learned: 1, system: 0 } as const;
  return [...db.rules].sort((a, b) => b.priority - a.priority || order[b.origin] - order[a.origin]);
}

/** History vote: the most frequent category/owner among confirmed txns with the same payee. */
function historyVote(db: Db, payee: string, sign: number) {
  const key = squash(payee);
  if (key.length < 4) return null;
  const cats = new Map<string, number>(), owners = new Map<string, number>();
  let n = 0;
  for (let i = db.txns.length - 1; i >= 0 && n < 40; i--) {
    const t = db.txns[i];
    if (t.excluded || Math.sign(t.amount) !== sign && t.category === 'income') continue;
    if (squash(t.payee) !== key) continue;
    if (!(t.locked?.category || t.locked?.owner)) continue;
    n++;
    if (t.locked?.category) cats.set(t.category, (cats.get(t.category) || 0) + 1);
    if (t.locked?.owner) owners.set(t.owner, (owners.get(t.owner) || 0) + 1);
  }
  if (!n) return null;
  const best = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1])[0];
  const c = best(cats), o = best(owners);
  return {
    category: c && c[1] / n >= 0.6 ? c[0] : undefined,
    owner: o && o[1] / n >= 0.6 ? o[0] : undefined,
    n,
  };
}

export function classify(db: Db, x: MatchInput): Classification {
  const rules = sortedRules(db);
  let category = '', owner: OwnerId = '', payee = '', exclude = false;
  let catConf = 0, ownConf = 0;
  const why: string[] = [];
  const ruleIds: string[] = [];
  const text = textOf(x);
  const refund = x.amount > 0 && REFUND_RE.test(text);

  for (const r of rules) {
    if (category && owner && payee) break;
    if (!ruleMatches(r, x)) continue;
    let used = false;
    const conf = r.origin === 'system' ? (r.card || r.account ? 0.95 : 0.86) : 0.98;
    if (r.setCategory && !category) {
      // income rules only for inflows; expense rules on refunds keep the category
      if (!(r.setCategory === 'income' && x.amount < 0) && !(x.amount > 0 && !refund && r.setCategory !== 'income' && r.origin === 'system' && !r.sign)) {
        category = r.setCategory; catConf = conf; used = true;
      }
    }
    if (r.setOwner && !owner) { owner = r.setOwner; ownConf = conf; used = true; }
    if (r.setPayee && !payee) { payee = r.setPayee; used = true; }
    if (r.exclude) { exclude = true; used = true; }
    if (used) { why.push(r.name); ruleIds.push(r.id); }
  }

  const pretty = payee || prettyPayee(x.payee || x.memo);
  const vote = historyVote(db, pretty, Math.sign(x.amount));
  if (vote) {
    if (vote.category && catConf < 0.97) { category = vote.category; catConf = 0.93; why.unshift(tr('как {n} раз раньше', { n: vote.n })); }
    if (vote.owner && ownConf < 0.97) { owner = vote.owner; ownConf = Math.max(ownConf, 0.93); }
  }

  let review: string | undefined;
  if (!category) {
    if (x.amount > 0) {
      if (INCOME_RE.test(text)) { category = 'income'; catConf = 0.9; why.push(tr('доход')); }
      else if (refund) { category = 'personal'; catConf = 0.6; review = tr('Возврат — проверьте категорию'); }
      else { category = 'income'; catConf = 0.55; review = tr('Доход или возврат?'); }
    } else {
      category = 'personal'; catConf = 0.35; review = tr('Проверьте категорию');
    }
  }
  // a one-person household: everything not marked otherwise is theirs
  if (!owner && db.people.length === 1) { owner = db.people[0].id; ownConf = 0.95; }
  if (!owner) { owner = UNKNOWN; ownConf = 0.3; }
  if (owner === UNKNOWN && !review && x.amount < 0) review = tr('Чей расход?');
  const confidence = Math.min(catConf, x.amount < 0 ? ownConf : 1);
  return { category, owner, payee: pretty, confidence, why: why.join(' · ') || tr('нет точного признака'), exclude, review, ruleIds };
}

export function inputOf(t: Txn | RawRow): MatchInput {
  return { payee: t.payee, memo: t.memo, type: (t as RawRow).type, amount: t.amount, account: t.account, card: t.card };
}

/**
 * Learn from a manual correction: create or update a "learned" rule keyed by payee.
 * Returns the new/updated rule or null if nothing sensible to learn.
 */
export function learnRule(db: Db, t: Txn, set: { category?: string; owner?: OwnerId }): Rule | null {
  const key = clean(t.payee);
  if (squash(key).length < 3) return null;
  const pattern = '/\\b' + escapeRegex(words(key)) + '\\b/';
  const existing = db.rules.find((r) => r.origin === 'learned' && r.pattern === pattern && (r.card || '') === (t.card || '') && (r.sign || '') === (t.amount > 0 ? 'in' : 'out'));
  const rule: Rule = existing ? { ...existing } : {
    id: uid('lr-'),
    name: prettyPayee(key),
    enabled: true,
    field: 'any',
    pattern,
    sign: t.amount > 0 ? 'in' : 'out',
    card: t.card || undefined,
    origin: 'learned',
    priority: 1000,
    createdAt: nowIso(),
  };
  if (set.category) rule.setCategory = set.category;
  if (set.owner) rule.setOwner = set.owner;
  if (!rule.setCategory && !rule.setOwner) return null;
  return rule;
}

export function describeRule(r: Rule, catName: (id: string) => string, ownerName: (id: string) => string): string {
  const cond: string[] = [];
  if (r.pattern) cond.push(tr('текст «{0}»', { '0': r.pattern.replace(/^\/|\/[a-z]*$/g, '').replace(/\\b/g, '').slice(0, 60) }));
  if (r.card) cond.push(tr('карта Debitk.{card}', { card: r.card }));
  if (r.account) cond.push(tr('счёт {account}', { account: r.account }));
  if (r.sign) cond.push(r.sign === 'in' ? tr('поступление') : tr('списание'));
  if (r.amountMin != null || r.amountMax != null) cond.push(tr('сумма {0}–{1} €', { '0': r.amountMin != null ? (r.amountMin / 100).toFixed(2) : '…', '1': r.amountMax != null ? (r.amountMax / 100).toFixed(2) : '…' }));
  const act: string[] = [];
  if (r.setCategory) act.push(catName(r.setCategory));
  if (r.setOwner) act.push(ownerName(r.setOwner));
  if (r.setPayee) act.push(tr('название «{setPayee}»', { setPayee: r.setPayee }));
  if (r.exclude) act.push(tr('не учитывать'));
  return `${cond.join(', ') || tr('всегда')} → ${act.join(', ')}`;
}
