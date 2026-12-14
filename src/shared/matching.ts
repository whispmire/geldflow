import type { Db, ImportCandidate, ImportKind, ImportPreview, Obligation, RawRow, Txn } from './types';
import { classify, inputOf } from './rules';
import { addDays, diffDays, hash, squash, uid, words } from './util';
import { t as tr } from './i18n';

const PAYPAL_RE = /paypal/;

/** Token similarity between two payee strings (0..1). */
export function similarity(a: string, b: string): number {
  const A = new Set(words(a).split(' ').filter((w) => w.length >= 3));
  const B = new Set(words(b).split(' ').filter((w) => w.length >= 3));
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const w of A) if (B.has(w) || [...B].some((x) => x.startsWith(w) || w.startsWith(x))) n++;
  return n / Math.min(A.size, B.size);
}

export function isPaypalMirror(row: { payee: string; memo: string; account: string }): boolean {
  return row.account !== 'paypal' && PAYPAL_RE.test(words(row.payee + ' ' + row.memo));
}

interface Pool { t: Txn; used: boolean }

/**
 * Build an import preview: classify every row, find exact/fuzzy duplicates,
 * PayPal↔bank mirrors, refunds and settlements of open obligations.
 */
export function buildPreview(db: Db, rows: RawRow[], meta: { fileName: string; kind: ImportKind; hash: string; filePath?: string; warnings?: string[] }): ImportPreview {
  const byExt = new Map<string, Txn>();
  for (const t of db.txns) for (const e of t.extIds || []) byExt.set(e, t);
  const pool: Pool[] = db.txns.map((t) => ({ t, used: false }));
  const candidates: ImportCandidate[] = [];
  const batchSeen = new Set<string>();

  for (const row of rows) {
    const key = row.extId || hash(JSON.stringify(row));
    const c0 = classify(db, inputOf(row as any));
    const cand: ImportCandidate = {
      key,
      row,
      category: c0.category,
      owner: c0.owner,
      payee: c0.payee,
      confidence: c0.confidence,
      why: c0.why,
      accept: true,
      review: c0.review,
    };
    if (row.skip) { cand.accept = false; cand.review = row.skip; cand.confidence = 1; candidates.push(cand); continue; }
    if (batchSeen.has(key)) { cand.accept = false; cand.duplicateOf = 'batch'; cand.review = tr('Повтор в файле'); candidates.push(cand); continue; }
    batchSeen.add(key);

    // 1. exact duplicate by external id
    const ex = row.extId ? byExt.get(row.extId) : undefined;
    if (ex) { cand.accept = false; cand.duplicateOf = ex.id; cand.confidence = 1; cand.why = tr('уже есть в базе'); candidates.push(cand); continue; }

    // 2. fuzzy duplicate: a migrated/manual txn with same amount near the date
    const fuzzy = findFuzzy(pool, row);
    if (fuzzy) {
      fuzzy.used = true;
      cand.accept = false; cand.duplicateOf = fuzzy.t.id; cand.confidence = 0.9;
      cand.why = tr('совпадает с записью ') + fuzzy.t.date.split('-').reverse().join('.') + ' · ' + fuzzy.t.payee;
      candidates.push(cand); continue;
    }

    // 3. PayPal ↔ bank mirror
    if (row.amount < 0 && isPaypalMirror(row)) {
      const pp = findMirror(pool, row, (t) => t.account === 'paypal' && !t.excluded);
      if (pp) {
        pp.used = true;
        cand.mirrors = pp.t.id; cand.mirrorAction = 'exclude-new';
        cand.why = tr('списание PayPal за «') + pp.t.payee + '»';
        cand.category = pp.t.category; cand.owner = pp.t.owner; cand.confidence = 0.95; cand.review = undefined;
      } else {
        // maybe it settles an open "pay later" purchase
        const ob = findPayLater(db, row);
        if (ob) {
          const src = db.txns.find((t) => t.id === ob.linkedTxn);
          cand.settles = ob.id; cand.confidence = 0.92; cand.review = undefined;
          cand.why = tr('оплата «Später bezahlen» · ') + ob.counterparty;
          if (src) { cand.category = src.category; cand.owner = src.owner; cand.payee = src.payee; }
        } else {
          cand.payee = cand.payee && !/paypal/i.test(cand.payee) ? cand.payee : 'PayPal';
          cand.review = cand.review || tr('Списание PayPal — детали появятся после импорта выписки PayPal');
        }
      }
    }
    if (row.account === 'paypal' && row.amount < 0 && !row.payLater) {
      const bank = findMirror(pool, row, (t) => t.account !== 'paypal' && !t.excluded && isPaypalMirror(t), true);
      if (bank) { bank.used = true; cand.mirrors = bank.t.id; cand.mirrorAction = 'exclude-existing'; cand.why += tr(' · заменяет списание PayPal в банке'); }
    }

    // 4. refunds
    if (row.amount > 0 && cand.category !== 'income') {
      const orig = findRefundOrigin(db, row, cand.payee);
      if (orig) { cand.refundOf = orig.id; cand.category = orig.category; cand.owner = orig.owner; cand.confidence = Math.max(cand.confidence, 0.9); cand.review = undefined; cand.why = tr('возврат за покупку ') + orig.date.split('-').reverse().join('.'); }
    }
    if (row.amount > 0) {
      const ob = findExpected(db, row, cand.payee);
      if (ob) { cand.settles = ob.id; cand.why += tr(' · закрывает «') + ob.title + '»'; if (cand.category === 'income' && ob.kind !== 'loan') { cand.category = ob.kind === 'deposit' ? 'debts' : cand.category; } cand.review = undefined; }
    }
    candidates.push(cand);
  }
  return {
    id: uid('imp-'),
    fileName: meta.fileName,
    filePath: meta.filePath,
    kind: meta.kind,
    hash: meta.hash,
    candidates,
    warnings: meta.warnings || [],
    alreadyImported: db.imports.some((f) => f.hash === meta.hash),
  };
}

function findFuzzy(pool: Pool[], row: RawRow): Pool | undefined {
  let best: Pool | undefined, bestScore = 0;
  for (const p of pool) {
    const t = p.t;
    if (p.used || t.amount !== row.amount) continue;
    if (t.source !== 'migration' && t.source !== 'manual') continue;
    // an account-specific txn with ext ids from the same account is not a fuzzy match
    if (t.extIds?.some((e) => e.startsWith(row.account === 'paypal' ? 'PP-' : 'S-'))) continue;
    const d = Math.abs(diffDays(t.date, row.date));
    if (d > 4) continue;
    const sim = Math.max(similarity(t.payee, row.payee), similarity(t.memo, row.payee + ' ' + row.memo));
    const score = (5 - d) + sim * 4;
    if (score > bestScore) { best = p; bestScore = score; }
  }
  return best;
}

function findMirror(pool: Pool[], row: RawRow | Txn, pred: (t: Txn) => boolean, reverse = false): Pool | undefined {
  let best: Pool | undefined, bestD = 99;
  for (const p of pool) {
    if (p.used || p.t.amount !== row.amount || !pred(p.t)) continue;
    // bank debit happens 0..7 days after the PayPal payment
    const d = reverse ? diffDays(row.date, p.t.date) : diffDays(p.t.date, row.date);
    if (d < -1 || d > 7) continue;
    if (Math.abs(d) < bestD) { best = p; bestD = Math.abs(d); }
  }
  return best;
}

function findPayLater(db: Db, row: RawRow): Obligation | undefined {
  return db.obligations.find((o) => o.status === 'open' && o.kind === 'paylater' && -o.amount - -o.settled === -row.amount && row.date >= o.created && row.date <= addDays(o.due || addDays(o.created, 45), 20));
}

export function findRefundOrigin(db: Db, row: { date: string; amount: number; payee: string; memo: string }, payee: string): Txn | undefined {
  const key = squash(payee);
  let best: Txn | undefined, score = 0;
  for (let i = db.txns.length - 1; i >= 0; i--) {
    const t = db.txns[i];
    if (t.amount >= 0 || t.excluded && t.excludeReason !== 'paylater') continue;
    const d = diffDays(t.date, row.date);
    if (d < 0 || d > 150) continue;
    if (-t.amount < row.amount) continue;
    const sim = key.length >= 4 && squash(t.payee) === key ? 1 : similarity(t.payee, payee + ' ' + row.memo);
    if (sim < 0.5) continue;
    const s = sim * 3 + (-t.amount === row.amount ? 3 : 0) + (1 - d / 150);
    if (s > score) { best = t; score = s; }
  }
  return best;
}

function findExpected(db: Db, row: { date: string; amount: number; payee: string; memo: string }, payee: string): Obligation | undefined {
  return db.obligations.find((o) => o.status === 'open' && o.amount > 0 && o.amount - o.settled >= row.amount && row.date >= o.created &&
    (similarity(o.counterparty, payee + ' ' + row.memo) >= 0.5 || (o.linkedTxn && db.txns.find((t) => t.id === o.linkedTxn && similarity(t.payee, payee) >= 0.5))));
}
