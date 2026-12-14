// Household setup: first-run wizard, people, cards, starting balance, learning
// from history and portable "household packs" (people + personal rules).
import type { Account, Category, Db, OwnerId, Person, Rule, Subscription, Txn } from './types';
import { HALF, SHARED, UNKNOWN } from './types';
import { Change } from './ops';
import { accountFor, PERSON_COLORS } from './defaults';
import { classify, inputOf, ruleMatches } from './rules';
import { escapeRegex, monthOf, nowIso, squash, todayISO, uid, words } from './util';
import { t as tr } from './i18n';

// ---------------------------------------------------------------- people

export function personId(name: string, taken: string[]): string {
  const base = (name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-zа-яё0-9]+/gi, '-').replace(/^-|-$/g, '') || 'person').slice(0, 24);
  let id = base, n = 2;
  const reserved = new Set([...taken, SHARED, HALF, UNKNOWN]);
  while (reserved.has(id)) id = `${base}-${n++}`;
  return id;
}

export function initials(name: string, others: string[] = []): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const one = (parts[0]?.[0] || '?').toUpperCase();
  if (!others.includes(one)) return one;
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : name.trim().slice(0, 2)).toUpperCase();
}

export interface SetupInput {
  people: { name: string; color?: string }[];
  banks: string[];
  /** Index of the person who owns the PayPal account, or 'shared'. */
  paypalOwner?: number | 'shared';
  /** Money on all accounts today (cents); optional. */
  balanceNow?: number;
  /** Close the first-run wizard right away. */
  finish?: boolean;
}

export function finishSetup(db: Db) {
  db.setup = { ...db.setup, done: true, at: nowIso(), mode: db.setup?.mode || 'wizard' };
}

/** First-run wizard: creates people, accounts and the household's own rules. */
export function setupHousehold(db: Db, input: SetupInput) {
  const ch = new Change(db);
  const names = input.people.map((p) => p.name.trim()).filter(Boolean).slice(0, 6);
  if (!names.length) throw new Error(tr('Укажите хотя бы одно имя'));
  const people: Person[] = [];
  for (const [i, name] of names.entries()) {
    const id = personId(name, [...db.people.map((p) => p.id), ...people.map((p) => p.id)]);
    const person: Person = { id, name, short: initials(name, people.map((p) => p.short)), color: input.people[i]?.color || PERSON_COLORS[i % PERSON_COLORS.length] };
    people.push(person);
    ch.put('people', person);
  }
  for (const b of input.banks) if (!db.accounts.some((a) => a.id === b)) ch.put('accounts', accountFor(b));
  if (input.banks.includes('paypal') && input.paypalOwner != null && people.length > 1) {
    const owner = input.paypalOwner === 'shared' ? SHARED : people[input.paypalOwner]?.id;
    if (owner) ch.put('rules', accountRule('paypal', owner, people));
  }
  // with a single person classify() gives them everything not marked otherwise
  const entry = ch.commit('setup', tr('настройка: {0}', { '0': names.join(', ') }));
  // the wizard continues (statements, cards, balance); finishSetup() closes it
  db.setup = { done: !!input.finish, at: nowIso(), mode: 'wizard' };
  if (input.balanceNow != null) setBalanceNow(db, input.balanceNow);
  if (db.txns.length) reclassifyOwners(db);
  return entry;
}

function accountRule(account: string, owner: OwnerId, people: Person[]): Rule {
  const who = people.find((p) => p.id === owner)?.name || (owner === SHARED ? tr('общие') : owner);
  return { id: 'hh-account-' + account, name: tr('Счёт {name} — {who}', { name: accountFor(account).name, who }), enabled: true, field: 'any', pattern: '', account, setOwner: owner, origin: 'user', priority: 750, createdAt: nowIso() };
}

/** Add a person later (Settings). */
export function addPerson(db: Db, name: string, color?: string) {
  if (!name.trim()) throw new Error(tr('Укажите имя'));
  const ch = new Change(db);
  const id = personId(name, db.people.map((p) => p.id));
  const p: Person = { id, name: name.trim(), short: initials(name, db.people.map((x) => x.short)), color: color || PERSON_COLORS[db.people.length % PERSON_COLORS.length] };
  ch.put('people', p);
  ch.commit('person.add', tr('участник «{name}»', { name: p.name }));
  return p;
}

/** Remove a person: their operations become "not assigned", rules pointing to them are removed. */
export function removePerson(db: Db, id: string) {
  const p = db.people.find((x) => x.id === id);
  if (!p) return null;
  const ch = new Change(db);
  for (const t of db.txns) {
    if (t.owner === id || t.splits?.some((s) => s.owner === id)) {
      ch.put('txns', { ...t, owner: t.owner === id ? UNKNOWN : t.owner, splits: t.splits?.map((s) => (s.owner === id ? { ...s, owner: UNKNOWN } : s)), locked: { ...t.locked, owner: false }, updatedAt: nowIso() });
    }
  }
  for (const r of db.rules) if (r.setOwner === id) ch.remove('rules', r.id);
  for (const s of db.subscriptions) if (s.owner === id) ch.put('subscriptions', { ...s, owner: UNKNOWN });
  ch.remove('people', id);
  return ch.commit('person.remove', tr('участник «{name}» удалён', { name: p.name }));
}

// ---------------------------------------------------------------- cards

export interface CardInfo { card: string; account: string; count: number; total: number; last: string; owner?: OwnerId; samples: string[] }

/** Cards seen in statements ("Debitk.15", "Karte …1234") with their current owner rule. */
export function cardsOf(db: Db): CardInfo[] {
  const m = new Map<string, CardInfo>();
  for (const t of db.txns) {
    if (!t.card) continue;
    const k = t.account + ':' + t.card;
    const c = m.get(k) || { card: t.card, account: t.account, count: 0, total: 0, last: t.date, samples: [] };
    c.count++; c.total += t.amount; if (t.date > c.last) c.last = t.date;
    if (c.samples.length < 3 && !c.samples.includes(t.payee)) c.samples.push(t.payee);
    m.set(k, c);
  }
  return [...m.values()]
    .map((c) => ({ ...c, owner: db.rules.find((r) => r.enabled && r.card === c.card && (!r.account || r.account === c.account) && r.setOwner)?.setOwner }))
    .sort((a, b) => b.count - a.count);
}

export function unassignedCards(db: Db): CardInfo[] {
  return db.people.length > 1 ? cardsOf(db).filter((c) => !c.owner) : [];
}

/** "This card belongs to …": stores a rule and updates operations paid with it. */
export function assignCard(db: Db, card: string, owner: OwnerId, account?: string) {
  const ch = new Change(db);
  const id = 'hh-card-' + (account ? account + '-' : '') + card;
  const who = db.people.find((p) => p.id === owner)?.name || (owner === SHARED ? tr('общая') : owner);
  ch.put('rules', { id, name: tr('Карта …{card} — {who}', { card, who }), enabled: true, field: 'any', pattern: '', card, account, setOwner: owner, origin: 'user', priority: 900, createdAt: nowIso() } as Rule);
  let changed = 0;
  for (const t of db.txns) {
    if (t.card !== card || (account && t.account !== account) || t.locked?.owner || t.owner === owner || t.splits?.length) continue;
    ch.put('txns', { ...t, owner, why: tr('карта …{card}', { card }), updatedAt: nowIso() });
    changed++;
  }
  return { entry: ch.commit('card.assign', tr('карта …{card} → {who}: изменено {changed}', { card, who, changed })), changed };
}

// ---------------------------------------------------------------- balance

/** Set the starting point so that today's balance equals `amount`. */
export function setBalanceNow(db: Db, amount: number, today = todayISO()) {
  const counted = db.txns.filter((t) => !t.excluded && t.date <= today);
  const first = counted.reduce((m, t) => (t.date < m ? t.date : m), today);
  const date = monthOf(first) + '-01';
  const sum = counted.reduce((a, t) => a + t.amount, 0);
  const before = structuredClone(db.opening);
  db.opening = { date, amount: amount - sum };
  return { before, after: db.opening };
}

// ---------------------------------------------------------------- learning

/**
 * Learn owner/category rules from history: payees with ≥ minCount operations
 * where one owner (or category) clearly dominates and the rules decide otherwise.
 */
export function learnFromHistory(db: Db, opts: { minCount?: number; share?: number; owners?: boolean; categories?: boolean } = {}) {
  const minCount = opts.minCount ?? 3, share = opts.share ?? 0.85;
  const groups = new Map<string, Txn[]>();
  for (const t of db.txns) {
    if (t.excluded || t.splits?.length || t.refundOf) continue;
    const k = words(t.payee);
    if (squash(k).length < 3 || /^запись из excel$/i.test(t.payee)) continue;
    const key = k + '|' + (t.amount > 0 ? 'in' : 'out');
    const arr = groups.get(key) || [];
    arr.push(t);
    groups.set(key, arr);
  }
  const ch = new Change(db);
  let created = 0;
  for (const [key, list] of groups) {
    if (list.length < minCount) continue;
    const [payeeKey, sign] = key.split('|') as [string, 'in' | 'out'];
    const top = (f: (t: Txn) => string) => {
      const m = new Map<string, number>();
      for (const t of list) m.set(f(t), (m.get(f(t)) || 0) + 1);
      const [v, n] = [...m].sort((a, b) => b[1] - a[1])[0];
      return n / list.length >= share ? v : undefined;
    };
    const owner = opts.owners !== false && db.people.length > 1 ? top((t) => t.owner) : undefined;
    const category = opts.categories !== false ? top((t) => t.category) : undefined;
    const c = classify({ ...db, txns: [] }, inputOf(list[0]));
    const setOwner = owner && owner !== UNKNOWN && owner !== c.owner ? owner : undefined;
    const setCategory = category && category !== c.category ? category : undefined;
    if (!setOwner && !setCategory) continue;
    const id = 'lr-h-' + squash(payeeKey).slice(0, 40) + '-' + sign;
    const existing = db.rules.find((r) => r.id === id);
    if (existing && existing.origin !== 'learned') continue;
    ch.put('rules', { id, name: list[0].payee.slice(0, 60), enabled: true, field: 'any', pattern: '/\\b' + escapeRegex(payeeKey) + '\\b/', sign, setOwner, setCategory, origin: 'learned', priority: 1000, createdAt: nowIso() } as Rule);
    created++;
  }
  return { entry: ch.commit('rules.learn', tr('выучено по истории правил: {created}', { created })), created };
}

/** After setup: give unassigned operations an owner from the (new) rules. */
export function reclassifyOwners(db: Db) {
  const ch = new Change(db);
  let n = 0;
  for (const t of db.txns) {
    if (t.locked?.owner || t.splits?.length || (t.owner !== UNKNOWN && (t.owner === SHARED || t.owner === HALF || db.people.some((p) => p.id === t.owner)))) continue;
    const c = classify({ ...db, txns: [] }, inputOf(t));
    if (c.owner !== t.owner) { ch.put('txns', { ...t, owner: c.owner, why: c.why, updatedAt: nowIso() }); n++; }
  }
  ch.commit('owners', tr('владельцы определены: {n}', { n }));
  return n;
}

// ---------------------------------------------------------------- household packs

export interface HouseholdPack {
  format: 'geldflow-household';
  version: 1;
  exportedAt: string;
  people: Person[];
  accounts?: Account[];
  categories?: Category[];
  rules: Rule[];
  subscriptions?: Partial<Subscription>[];
}

export function exportPack(db: Db): HouseholdPack {
  return {
    format: 'geldflow-household',
    version: 1,
    exportedAt: nowIso(),
    people: db.people,
    accounts: db.accounts.filter((a) => a.id !== 'excel'),
    categories: db.categories,
    rules: db.rules.filter((r) => r.origin !== 'system'),
    subscriptions: db.subscriptions
      .filter((s) => s.end || s.cancelBy || s.note || s.start || s.url)
      .map((s) => ({ name: s.name, match: s.match, end: s.end, cancelBy: s.cancelBy, note: s.note, start: s.start, url: s.url, owner: s.owner, category: s.category, cycle: s.cycle, day: s.day, amount: s.amount })),
  };
}

export function parsePack(text: string): HouseholdPack {
  let p: any;
  try { p = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error(tr('Файл не является набором правил GeldFlow')); }
  if (p?.format !== 'geldflow-household' || !Array.isArray(p.rules) || !Array.isArray(p.people)) throw new Error(tr('Файл не является набором правил GeldFlow'));
  for (const r of p.rules) if (typeof r?.id !== 'string' || typeof r?.name !== 'string') throw new Error(tr('Повреждённое правило в наборе'));
  for (const x of p.people) if (typeof x?.id !== 'string' || typeof x?.name !== 'string') throw new Error(tr('Повреждённый участник в наборе'));
  return p as HouseholdPack;
}

/** Merge a pack into the database (people, accounts, categories, rules, subscription facts). */
export function applyPack(db: Db, pack: HouseholdPack) {
  const ch = new Change(db);
  for (const p of pack.people) ch.put('people', { ...(db.people.find((x) => x.id === p.id) || {}), ...p });
  for (const a of pack.accounts || []) ch.put('accounts', { ...(db.accounts.find((x) => x.id === a.id) || {}), ...a });
  for (const c of pack.categories || []) ch.put('categories', { ...(db.categories.find((x) => x.id === c.id) || {}), ...c });
  for (const r of pack.rules) ch.put('rules', { ...r, origin: r.origin === 'system' ? 'user' : r.origin });
  let subs = 0;
  for (const s of pack.subscriptions || []) {
    if (!s.name) continue;
    const ex = db.subscriptions.find((x) => x.name.toLowerCase() === s.name!.toLowerCase() || (!!s.match && x.match === s.match));
    const facts = Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)) as Partial<Subscription>;
    if (ex) { ch.put('subscriptions', { ...ex, ...facts, id: ex.id, history: ex.history }); subs++; }
    else if (s.start || s.amount != null) {
      ch.put('subscriptions', {
        id: uid('sub-'), name: s.name, match: s.match || '/' + escapeRegex(words(s.name)) + '/', amount: s.amount || 0, cycle: s.cycle || 'month', day: s.day || 1,
        owner: s.owner || UNKNOWN, category: s.category || 'fixed', active: true, history: [], auto: false, confirmed: true, ...facts,
      } as Subscription);
      subs++;
    }
  }
  const entry = ch.commit('pack', tr('набор правил: {length} чел., {length1} правил', { length: pack.people.length, length1: pack.rules.length }));
  if (pack.people.length) db.setup = { done: true, at: nowIso(), mode: db.setup?.mode || 'pack' };
  if (db.txns.length) reclassifyOwners(db);
  return { entry, people: pack.people.length, rules: pack.rules.length, subscriptions: subs };
}

/** Rules (enabled) that match an operation — explains owners in the UI. */
export function rulesFor(db: Db, t: Txn): Rule[] {
  return db.rules.filter((r) => ruleMatches(r, inputOf(t)));
}
