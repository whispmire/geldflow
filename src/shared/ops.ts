// Mutations of the database. Every change goes through a Change set so it is
// recorded in the history and can be undone.
import type {
  Budget, Category, Collection, Db, Goal, HistoryEntry, ImportCandidate, ImportFile, ImportPreview, Notice, Obligation, OwnerId,
  Patch, Person, Rule, Settings, Split, Subscription, Txn, Account,
} from './types';
import { HALF, UNKNOWN } from './types';
import { classify, inputOf, learnRule } from './rules';
import { detectSubscriptions, priceHistory, subMatches } from './subscriptions';
import { addDays, monthOf, nowIso, todayISO, uid } from './util';
import { accountFor, relabelDefaults } from './defaults';
import { t as tr, setLang } from './i18n';

type Item = { id: string };

export class Change {
  patches: Patch[] = [];
  constructor(public db: Db) {}

  private list(col: Collection): Item[] {
    return (this.db as any)[col] as Item[];
  }

  put<T extends Item>(col: Collection, item: T): T {
    const arr = this.list(col);
    const i = arr.findIndex((x) => x.id === item.id);
    const before = i >= 0 ? structuredClone(arr[i]) : null;
    if (i >= 0) arr[i] = item; else arr.push(item);
    this.patches.push({ col, id: item.id, before, after: structuredClone(item) });
    return item;
  }

  remove(col: Collection, id: string) {
    const arr = this.list(col);
    const i = arr.findIndex((x) => x.id === id);
    if (i < 0) return;
    this.patches.push({ col, id, before: structuredClone(arr[i]), after: null });
    arr.splice(i, 1);
  }

  get<T>(col: Collection, id: string): T | undefined {
    return this.list(col).find((x) => x.id === id) as T | undefined;
  }

  commit(action: string, summary: string): HistoryEntry | null {
    if (!this.patches.length) return null;
    // collapse multiple patches of the same record
    const merged = new Map<string, Patch>();
    for (const p of this.patches) {
      const k = p.col + ':' + p.id;
      const prev = merged.get(k);
      if (prev) prev.after = p.after; else merged.set(k, { ...p });
    }
    const entry: HistoryEntry = { id: uid('h-'), at: nowIso(), action, summary, patches: [...merged.values()] };
    // drop redo branch
    this.db.history = this.db.history.filter((h) => !h.undone);
    this.db.history.push(entry);
    if (this.db.history.length > 400) {
      // keep the log, but drop heavy patches of very old entries
      for (const h of this.db.history.slice(0, this.db.history.length - 400)) h.patches = [];
    }
    if (this.db.history.length > 3000) this.db.history.splice(0, this.db.history.length - 3000);
    this.db.updatedAt = nowIso();
    return entry;
  }
}

function applyPatches(db: Db, patches: Patch[], dir: 'undo' | 'redo') {
  const seq = dir === 'undo' ? [...patches].reverse() : patches;
  for (const p of seq) {
    const arr = (db as any)[p.col] as Item[];
    const target = dir === 'undo' ? p.before : p.after;
    const i = arr.findIndex((x) => x.id === p.id);
    if (target == null) { if (i >= 0) arr.splice(i, 1); }
    else if (i >= 0) arr[i] = structuredClone(target) as Item;
    else arr.push(structuredClone(target) as Item);
  }
}

export function undo(db: Db): HistoryEntry | null {
  const h = [...db.history].reverse().find((x) => !x.undone && x.patches.length);
  if (!h) return null;
  applyPatches(db, h.patches, 'undo');
  h.undone = true;
  db.updatedAt = nowIso();
  return h;
}

export function redo(db: Db): HistoryEntry | null {
  const h = db.history.find((x) => x.undone);
  if (!h) return null;
  applyPatches(db, h.patches, 'redo');
  h.undone = false;
  db.updatedAt = nowIso();
  return h;
}

// ---------------------------------------------------------------- txns
export type TxnPatch = Partial<Pick<Txn, 'date' | 'amount' | 'payee' | 'memo' | 'category' | 'owner' | 'account' | 'status' | 'note' | 'excluded' | 'excludeReason' | 'subscriptionId' | 'refundOf' | 'splits'>>;

export function newTxn(p: Partial<Txn> & Pick<Txn, 'date' | 'amount'>): Txn {
  const now = nowIso();
  return {
    id: uid('t-'),
    payee: '',
    memo: '',
    category: p.amount > 0 ? 'income' : 'personal',
    owner: UNKNOWN,
    account: 'cash',
    status: 'booked',
    source: 'manual',
    createdAt: now,
    updatedAt: now,
    ...p,
  };
}

export function updateTxns(db: Db, ids: string[], patch: TxnPatch, opts: { learn?: boolean } = {}) {
  const ch = new Change(db);
  let learned = 0;
  for (const id of ids) {
    const t = ch.get<Txn>('txns', id);
    if (!t) continue;
    const next: Txn = { ...t, ...patch, updatedAt: nowIso() };
    if (patch.category !== undefined || patch.owner !== undefined) {
      next.locked = { ...t.locked, ...(patch.category !== undefined ? { category: true } : {}), ...(patch.owner !== undefined ? { owner: true } : {}) };
      next.review = undefined;
      if (patch.category !== undefined || patch.owner !== undefined) next.why = tr('изменено вручную');
    }
    if (patch.splits !== undefined && patch.splits && patch.splits.length) {
      next.locked = { category: true, owner: true };
      next.review = undefined;
    }
    if (patch.excluded === false) { next.excludeReason = undefined; next.duplicateOf = undefined; }
    ch.put('txns', next);
    if (opts.learn && (patch.category || patch.owner)) {
      const r = learnRule(db, next, { category: patch.category, owner: patch.owner });
      if (r) { ch.put('rules', r); learned++; }
    }
  }
  const what = patch.category ? tr('категория') : patch.owner ? tr('владелец') : patch.splits ? tr('разделение') : tr('изменение');
  return { entry: ch.commit('txn.update', `${what}: ${ids.length} ${ids.length === 1 ? tr('операция') : tr('операций')}${learned ? tr(' · правило запомнено') : ''}`), learned };
}

export function createTxn(db: Db, t: Txn) {
  const ch = new Change(db);
  if (t.amount < 0 && !t.locked) {
    const c = classify(db, inputOf(t));
    if (!t.payee) t.payee = c.payee;
  }
  ch.put('txns', t);
  return ch.commit('txn.create', tr('добавлено: {0}', { '0': t.payee || tr('операция') }));
}

export function deleteTxns(db: Db, ids: string[]) {
  const ch = new Change(db);
  for (const id of ids) ch.remove('txns', id);
  return ch.commit('txn.delete', tr('удалено операций: {length}', { length: ids.length }));
}

export function splitTxn(db: Db, id: string, splits: Split[]) {
  const t = db.txns.find((x) => x.id === id);
  if (!t) throw new Error(tr('Операция не найдена'));
  const total = splits.reduce((a, s) => a + s.amount, 0);
  if (splits.length && total !== t.amount) throw new Error(tr('Сумма частей должна совпадать с суммой операции'));
  return updateTxns(db, [id], { splits: splits.length > 1 ? splits : undefined, ...(splits.length === 1 ? { category: splits[0].category, owner: splits[0].owner } : {}) });
}

// ---------------------------------------------------------------- import
export function commitImport(db: Db, preview: ImportPreview, decisions: Record<string, Partial<ImportCandidate>>) {
  const ch = new Change(db);
  // a statement from a bank we have not seen yet adds that account
  for (const id of new Set(preview.candidates.map((c) => c.row.account))) {
    if (id && !db.accounts.some((a) => a.id === id)) ch.put('accounts', accountFor(id));
  }
  let added = 0, dup = 0, skipped = 0;
  let from = '', to = '';
  for (const c0 of preview.candidates) {
    const c = { ...c0, ...(decisions[c0.key] || {}) };
    const r = c.row;
    if (!from || r.date < from) from = r.date;
    if (!to || r.date > to) to = r.date;
    if (c.duplicateOf && !c.accept) {
      dup++;
      // remember the external id on the matched txn so the next import is exact
      const ex = c.duplicateOf !== 'batch' ? ch.get<Txn>('txns', c.duplicateOf) : undefined;
      if (ex && r.extId && !(ex.extIds || []).includes(r.extId)) {
        // a nameless cell from the old workbook takes the statement's real details
        const generic = ex.payee === 'Запись из Excel' || /^Ячейка /.test(ex.memo || '');
        ch.put('txns', {
          ...ex, extIds: [...(ex.extIds || []), r.extId], card: ex.card || r.card,
          payee: generic ? c.payee : ex.payee, memo: generic ? r.memo : ex.memo || r.memo,
          account: generic ? r.account : ex.account, updatedAt: nowIso(),
        });
      }
      continue;
    }
    if (!c.accept) { skipped++; continue; }
    const t = newTxn({
      date: r.date,
      amount: r.amount,
      payee: c.payee,
      memo: r.memo,
      category: c.category,
      owner: c.owner,
      account: r.account,
      status: r.pending ? 'pending' : 'booked',
      source: 'import',
      file: preview.fileName,
      card: r.card,
      extIds: r.extId ? [r.extId] : [],
      why: c.why,
      review: c.review,
      refundOf: c.refundOf,
      subscriptionId: c.subscriptionId,
    });
    if (decisions[c0.key]?.category) t.locked = { ...t.locked, category: true };
    if (decisions[c0.key]?.owner) t.locked = { ...t.locked, owner: true };
    if (c.mirrors && c.mirrorAction === 'exclude-new') { t.excluded = true; t.excludeReason = 'duplicate'; t.duplicateOf = c.mirrors; }
    if (c.mirrors && c.mirrorAction === 'exclude-existing') {
      const bank = ch.get<Txn>('txns', c.mirrors);
      if (bank) ch.put('txns', { ...bank, excluded: true, excludeReason: 'duplicate', duplicateOf: t.id, updatedAt: nowIso() });
    }
    if (r.payLater) {
      // "Später bezahlen": the purchase is a debt until PayPal debits the bank
      t.excluded = true; t.excludeReason = 'paylater';
      ch.put('obligations', {
        id: uid('ob-'), kind: 'paylater', title: c.payee + ' · PayPal «Später bezahlen»', counterparty: 'PayPal', amount: r.amount, settled: 0,
        created: r.date, due: addDays(r.date, 30), owner: c.owner, linkedTxn: t.id, settlements: [], status: 'open', auto: true,
      } satisfies Obligation);
    }
    if (c.settles) {
      const ob = ch.get<Obligation>('obligations', c.settles);
      if (ob) {
        const settled = ob.settled + t.amount;
        const done = ob.amount > 0 ? settled >= ob.amount : settled <= ob.amount;
        ch.put('obligations', { ...ob, settled, settlements: [...ob.settlements, t.id], status: done ? 'done' : 'open' });
      }
    }
    ch.put('txns', t);
    added++;
  }
  const file: ImportFile = { id: uid('f-'), name: preview.fileName, hash: preview.hash, kind: preview.kind, at: nowIso(), added, duplicates: dup, skipped, from, to };
  db.imports.push(file);
  const entry = ch.commit('import', tr('импорт «{fileName}»: +{added}, повторов {dup}', { fileName: preview.fileName, added, dup }));
  return { entry, file };
}

// ---------------------------------------------------------------- rules
export function putRule(db: Db, r: Rule) {
  const ch = new Change(db);
  ch.put('rules', r);
  return ch.commit('rule.put', tr('правило «{name}»', { name: r.name }));
}
export function removeRule(db: Db, id: string) {
  const ch = new Change(db);
  ch.remove('rules', id);
  return ch.commit('rule.remove', tr('правило удалено'));
}

/** Re-run rules over history. Locked (user-set) fields are kept. */
export function applyRulesToHistory(db: Db, opts: { categories: boolean; owners: boolean; onlyUnknown?: boolean; from?: string }) {
  const ch = new Change(db);
  let changed = 0;
  for (const t of db.txns) {
    if (opts.from && t.date < opts.from) continue;
    if (t.splits?.length) continue;
    const c = classify({ ...db, txns: [] }, inputOf(t));
    const next: Txn = { ...t };
    let dirty = false;
    if (opts.categories && !t.locked?.category && c.confidence >= 0.5 && c.category !== t.category && !t.refundOf && !(opts.onlyUnknown && t.category !== 'personal')) {
      if (!(t.amount > 0 && t.category !== 'income' && c.category === 'income')) { next.category = c.category; dirty = true; }
    }
    if (opts.owners && !t.locked?.owner && c.owner !== UNKNOWN && c.owner !== t.owner && !(opts.onlyUnknown && t.owner !== UNKNOWN)) { next.owner = c.owner; dirty = true; }
    if (dirty) { next.why = c.why; next.review = undefined; next.updatedAt = nowIso(); ch.put('txns', next); changed++; }
  }
  return { entry: ch.commit('rules.apply', tr('правила применены к истории: изменено {changed}', { changed })), changed };
}

// ---------------------------------------------------------------- subscriptions
export function putSubscription(db: Db, s: Subscription) {
  const ch = new Change(db);
  s.history = priceHistory(db, s).length ? priceHistory(db, s) : s.history;
  ch.put('subscriptions', s);
  return ch.commit('sub.put', tr('подписка «{name}»', { name: s.name }));
}
export function removeSubscription(db: Db, id: string) {
  const ch = new Change(db);
  ch.remove('subscriptions', id);
  for (const t of db.txns.filter((t) => t.subscriptionId === id)) ch.put('txns', { ...t, subscriptionId: undefined });
  return ch.commit('sub.remove', tr('подписка удалена'));
}
export function runSubscriptionDetection(db: Db) {
  const found = detectSubscriptions(db);
  const ch = new Change(db);
  for (const s of found) ch.put('subscriptions', s);
  // refresh price history of existing subscriptions
  for (const s of db.subscriptions) {
    const h = priceHistory(db, s);
    if (JSON.stringify(h) !== JSON.stringify(s.history)) ch.put('subscriptions', { ...s, history: h, amount: h.length ? h[h.length - 1].amount : s.amount });
  }
  return { entry: ch.commit('sub.detect', tr('найдено подписок: {length}', { length: found.length })), found: found.length };
}
export function linkSubscription(db: Db, subId: string, txnIds: string[]) {
  const ch = new Change(db);
  for (const id of txnIds) { const t = ch.get<Txn>('txns', id); if (t) ch.put('txns', { ...t, subscriptionId: subId }); }
  return ch.commit('sub.link', tr('платежи привязаны к подписке'));
}

// ---------------------------------------------------------------- generic CRUD
export function putItem(db: Db, col: 'obligations' | 'budgets' | 'goals' | 'categories' | 'people' | 'accounts', item: Obligation | Budget | Goal | Category | Person | Account, label: string) {
  const ch = new Change(db);
  ch.put(col, item as Item);
  return ch.commit(col + '.put', label);
}
export function removeItem(db: Db, col: 'obligations' | 'budgets' | 'goals' | 'categories' | 'people' | 'accounts', id: string, label: string) {
  const ch = new Change(db);
  if (col === 'categories') {
    const used = db.txns.some((t) => t.category === id);
    if (used) throw new Error(tr('Категория используется в операциях. Сначала перенесите операции в другую категорию.'));
  }
  ch.remove(col, id);
  return ch.commit(col + '.remove', label);
}

/** Mark a purchase as "waiting for a refund". */
export function expectRefund(db: Db, txnId: string, amount: number, due?: string, note?: string) {
  const t = db.txns.find((x) => x.id === txnId);
  if (!t) throw new Error(tr('Операция не найдена'));
  const ch = new Change(db);
  ch.put('obligations', {
    id: uid('ob-'), kind: 'refund', title: tr('Возврат · ') + t.payee, counterparty: t.payee, amount: Math.abs(amount), settled: 0,
    created: t.date, due, owner: t.owner, linkedTxn: t.id, settlements: [], status: 'open', note, auto: false,
  } satisfies Obligation);
  return ch.commit('refund.expect', tr('ожидается возврат от «{payee}»', { payee: t.payee }));
}

export function settleObligation(db: Db, obId: string, txnId: string) {
  const ch = new Change(db);
  const ob = ch.get<Obligation>('obligations', obId);
  const t = ch.get<Txn>('txns', txnId);
  if (!ob || !t) throw new Error(tr('Не найдено'));
  const settled = ob.settled + t.amount;
  const done = ob.amount > 0 ? settled >= ob.amount : settled <= ob.amount;
  ch.put('obligations', { ...ob, settled, settlements: [...ob.settlements, t.id], status: done ? 'done' : 'open' });
  if (ob.kind === 'refund' && ob.linkedTxn) {
    const orig = ch.get<Txn>('txns', ob.linkedTxn);
    ch.put('txns', { ...t, refundOf: ob.linkedTxn, category: orig?.category || t.category, owner: orig?.owner || t.owner, locked: { category: true, owner: true } });
  }
  return ch.commit('obligation.settle', tr('«{title}»: учтено {1} €', { title: ob.title, '1': Math.abs(t.amount) / 100 }));
}

export function updateSettings(db: Db, patch: Partial<Settings>) {
  if (patch.lang && patch.lang !== (db.settings.lang || 'ru')) {
    relabelDefaults(db, db.settings.lang || 'ru', patch.lang);
    setLang(patch.lang);
  }
  db.settings = { ...db.settings, ...patch };
  db.updatedAt = nowIso();
}

export function setOpening(db: Db, date: string, amount: number) {
  db.opening = { date, amount };
  db.updatedAt = nowIso();
}

export function addNotice(db: Db, n: Omit<Notice, 'id' | 'at' | 'read'>): Notice | null {
  if (n.key && db.notices.some((x) => x.key === n.key)) return null;
  const notice: Notice = { id: uid('n-'), at: nowIso(), read: false, ...n };
  db.notices.unshift(notice);
  if (db.notices.length > 300) db.notices.length = 300;
  return notice;
}

/** Owner helper: display order of owner options. */
export function ownerOptions(db: Db): OwnerId[] {
  return [...db.people.map((p) => p.id), HALF, 'shared', UNKNOWN];
}

export function txnsOfMonth(db: Db, month: string) {
  return db.txns.filter((t) => monthOf(t.date) === month);
}

export { todayISO };
