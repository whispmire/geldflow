// Online banking over FinTS 3.0 (PIN/TAN, pushTAN/decoupled, chipTAN, photoTAN).
// A Flow is a conversation with the user: it emits steps (TAN wanted, choose
// accounts …) and waits for the answers the UI sends back. The PIN lives only in
// memory for the length of one flow and is never written anywhere.
import type { BankLink, BankLinkAccount, FintsStep, RawRow } from '../../shared/types';
import { nowIso, todayISO, addDays, uid } from '../../shared/util';
import { accountIdOf, bankTxRows, fromLibTx, type BankTx } from '../importers/banktx';
import { parseCamt, parseMt940 } from '../importers/camt';
import { bankOfBlz } from '../importers/bankdir';
import { t as tr } from '../../shared/i18n';

export class CancelledError extends Error { constructor() { super('CANCELLED'); } }

export class Flow {

  private waiter: ((v: unknown) => void) | null = null;
  private failer: ((e: Error) => void) | null = null;
  cancelled = false;
  last: FintsStep | null = null;
  constructor(private out: (s: FintsStep) => void, readonly id = uid('fints')) {}

  show(s: FintsStep) { this.last = s; this.out(s); }

  /** Show a step and wait for the user's answer. */
  ask<T>(s: FintsStep): Promise<T> {
    if (this.cancelled) return Promise.reject(new CancelledError());
    return new Promise<T>((res, rej) => { this.waiter = res as (v: unknown) => void; this.failer = rej; this.show(s); });
  }

  /** Wait up to ms; an answer from the UI ("I confirmed it") ends the wait early. */
  wait(ms: number): Promise<void> {
    if (this.cancelled) return Promise.reject(new CancelledError());
    return new Promise<void>((res, rej) => {
      const t = setTimeout(() => { this.waiter = this.failer = null; res(); }, ms);
      this.waiter = () => { clearTimeout(t); res(); };
      this.failer = (e) => { clearTimeout(t); rej(e); };
    });
  }

  answer(v: unknown) { const w = this.waiter; this.waiter = this.failer = null; w?.(v); }

  cancel() { this.cancelled = true; const f = this.failer; this.waiter = this.failer = null; f?.(new CancelledError()); }
}

// ------------------------------------------------------------------ library surface we use
interface Answer { code: number; text: string }
interface Resp {
  success: boolean; requiresTan: boolean; bankAnswers: Answer[]; tanReference?: string; tanChallenge?: string;
  tanPhoto?: { mimeType: string; image: Uint8Array }; tanChallengeHhdUc?: string; error?: { message: string };
  bankingInformationUpdated?: boolean;
}
interface StmtResp extends Resp { statements: any[]; rawDocuments?: { format: 'camt' | 'mt940'; content: string }[] }
interface TanMethod { id: number; name: string; isDecoupled: boolean; activeTanMedia: string[]; tanMediaRequirement: number; decoupled?: { maxStatusRequests: number; waitingSecondsBeforeFirstStatusRequest: number; waitingSecondsBetweenStatusRequests: number } }
interface UpdAccount { accountNumber: string; subAccountId?: string; iban?: string; holder1?: string; product?: string; currency?: string; accountType?: string }
interface Config {
  availableTanMethods: TanMethod[]; selectedTanMethod?: TanMethod; bankingInformation: { upd?: { bankAccounts: UpdAccount[] } } & Record<string, unknown>;
}
export interface Client {
  config: Config;
  selectTanMethod(id: number): TanMethod;
  selectTanMedia(name: string): void;
  canGetTanMedia(): boolean;
  getTanMedia(): Promise<Resp & { tanMediaList?: string[] }>;
  synchronize(): Promise<Resp>;
  synchronizeWithTan(ref: string, tan?: string): Promise<Resp>;
  canGetAccountStatements(a?: UpdAccount): boolean;
  getAccountStatements(a: UpdAccount, from?: Date, to?: Date): Promise<StmtResp>;
  getAccountStatementsWithTan(ref: string, tan?: string): Promise<StmtResp>;
  canGetAccountBalance(a?: UpdAccount): boolean;
  getAccountBalance(a: UpdAccount): Promise<Resp & { balance?: { balance?: number; date?: Date } }>;
  getAccountBalanceWithTan(ref: string, tan?: string): Promise<Resp & { balance?: { balance?: number } }>;
}
export interface Lib {
  FinTSConfig: {
    forFirstTimeUse(pid: string, ver: string, url: string, blz: string, user?: string, pin?: string, customer?: string): any;
    fromBankingInformation(pid: string, ver: string, info: any, user?: string, pin?: string, tanMethodId?: number, tanMedia?: string, customer?: string): any;
  };
  FinTSClient: new (config: any) => Client;
}
export interface Deps { lib: Lib; productId: string; productVersion: string }

export const loadLib = async (): Promise<Lib> => (await import('lib-fints')) as unknown as Lib;

// ------------------------------------------------------------------ helpers
export function bankError(r: Resp): string {
  if (r.error?.message) return humanize(r.error.message);
  const bad = r.bankAnswers.filter((a) => a.code >= 9000);
  const text = (bad.length ? bad : r.bankAnswers).map((a) => `${a.text} (${a.code})`).join(' · ');
  return humanize(text || tr('Банк отклонил запрос'));
}

function humanize(t: string): string {
  if (/produkt|product|9078|registr/i.test(t)) return tr('Банк не принял регистрацию программы для FinTS. {t}', { t });
  if (/pin|9931|9942|9340|gesperrt|ungültig|ungueltig|falsch/i.test(t)) return tr('Банк отклонил вход: проверьте логин и PIN онлайн-банкинга. {t}', { t });
  if (/fetch failed|ENOTFOUND|ECONN|timeout|Timeout|certificate|status code/i.test(t)) return tr('Нет соединения с банком. Проверьте интернет и адрес FinTS. {t}', { t });
  return t;
}

const accountKey = (a: UpdAccount) => `${a.accountNumber}/${a.subAccountId || ''}`;

async function withTan<R extends Resp>(flow: Flow, client: Client, first: R, cont: (ref: string, tan?: string) => Promise<R>): Promise<R> {
  let r = first;
  let polls = 0;
  while (r.success && r.requiresTan) {
    const m = client.config.selectedTanMethod;
    const ref = r.tanReference!;
    if (m?.isDecoupled) {
      if (polls === 0) flow.show({ kind: 'tan', challenge: r.tanChallenge || tr('Подтвердите вход в приложении банка (pushTAN / SecureGo).'), decoupled: true });
      const secs = polls === 0 ? m.decoupled?.waitingSecondsBeforeFirstStatusRequest : m.decoupled?.waitingSecondsBetweenStatusRequests;
      await flow.wait(Math.min(10, Math.max(1, secs ?? 2)) * 1000);
      if (++polls > Math.max(30, m.decoupled?.maxStatusRequests || 0)) throw new Error(tr('Подтверждение в приложении банка не получено. Попробуйте ещё раз.'));
      r = await cont(ref);
    } else {
      const photo = r.tanPhoto ? `data:${r.tanPhoto.mimeType};base64,${Buffer.from(r.tanPhoto.image).toString('base64')}` : undefined;
      const tan = String(await flow.ask<string>({ kind: 'tan', challenge: r.tanChallenge || tr('Введите TAN'), decoupled: false, photo, flicker: photo ? undefined : r.tanChallengeHhdUc }) || '').trim();
      if (!tan) throw new CancelledError();
      r = await cont(ref, tan);
    }
  }
  if (!r.success) throw new Error(bankError(r));
  return r;
}

// ------------------------------------------------------------------ connect a bank
export interface ConnectParams { blz: string; url: string; userId: string; customerId?: string; pin: string }

export async function connect(flow: Flow, deps: Deps, p: ConnectParams): Promise<{ link: BankLink; client: Client }> {
  if (!deps.productId) throw new Error(tr('FinTS ещё не включён в этой версии: нет номера регистрации программы. Загружайте выписки файлами (CSV, CAMT, MT940, PDF).'));
  const blz = p.blz.replace(/\s/g, '');
  if (!/^\d{8}$/.test(blz)) throw new Error(tr('Код банка (BLZ) — 8 цифр'));
  if (!/^https:\/\//.test(p.url)) throw new Error(tr('Адрес FinTS должен начинаться с https://'));
  if (!p.userId.trim() || !p.pin) throw new Error(tr('Введите логин и PIN онлайн-банкинга'));
  const { FinTSConfig, FinTSClient } = deps.lib;
  const client = new FinTSClient(FinTSConfig.forFirstTimeUse(deps.productId, deps.productVersion, p.url, blz, p.userId.trim(), p.pin, p.customerId?.trim() || undefined));
  flow.show({ kind: 'busy', text: tr('Соединение с банком…') });
  await withTan(flow, client, await client.synchronize(), (ref, tan) => client.synchronizeWithTan(ref, tan));

  const methods = client.config.availableTanMethods || [];
  if (!methods.length) throw new Error(tr('Банк не сообщил ни одного способа подтверждения (TAN).'));
  const preferred = methods.length === 1 ? methods[0].id
    : await flow.ask<number>({ kind: 'tanMethod', methods: methods.map((m) => ({ id: m.id, name: m.name, decoupled: m.isDecoupled })) });
  const method = client.selectTanMethod(+preferred);
  let media: string | undefined;
  if (method.tanMediaRequirement === 2) {
    let list = method.activeTanMedia || [];
    if (!list.length && client.canGetTanMedia()) {
      const tr = await client.getTanMedia();
      list = tr.tanMediaList || [];
    }
    if (list.length === 1) media = list[0];
    else if (list.length > 1) media = await flow.ask<string>({ kind: 'tanMedia', media: list });
    if (media) client.selectTanMedia(media);
  }
  flow.show({ kind: 'busy', text: tr('Получаю список счетов…') });
  await withTan(flow, client, await client.synchronize(), (ref, tan) => client.synchronizeWithTan(ref, tan));

  const upd = client.config.bankingInformation.upd?.bankAccounts || [];
  const usable = upd.filter((a) => client.canGetAccountStatements(a));
  if (!usable.length) throw new Error(tr('Банк не разрешает загружать выписки по этим счетам через FinTS.'));
  const list = usable.map((a) => ({ key: accountKey(a), iban: a.iban || '', name: a.product || a.accountType || a.accountNumber, holder: a.holder1 || '' }));
  const chosen = usable.length === 1 ? [list[0].key] : await flow.ask<string[]>({ kind: 'accounts', accounts: list });
  if (!chosen?.length) throw new CancelledError();

  const link: BankLink = {
    id: uid('bank'), blz, bankName: bankOfBlz(blz)?.name || tr('Банк {blz}', { blz }), url: p.url, userId: p.userId.trim(),
    customerId: p.customerId?.trim() || undefined, tanMethodId: method.id, tanMethodName: method.name, tanMediaName: media,
    bankingInfo: JSON.parse(JSON.stringify(client.config.bankingInformation)),
    accounts: usable.map((a): BankLinkAccount => ({
      key: accountKey(a), iban: a.iban || '', number: a.accountNumber, subAccount: a.subAccountId,
      name: a.product || a.accountNumber, holder: a.holder1 || '', account: accountIdOf(a.iban, blz), enabled: chosen.includes(accountKey(a)),
    })),
    createdAt: nowIso(),
  };
  return { link, client };
}

/** A client for a saved connection (no new synchronization needed). */
export function reopen(deps: Deps, link: BankLink, pin: string): Client {
  if (!deps.productId) throw new Error(tr('FinTS ещё не включён в этой версии.'));
  if (!pin) throw new Error(tr('Введите PIN онлайн-банкинга'));
  const { FinTSConfig, FinTSClient } = deps.lib;
  return new FinTSClient(FinTSConfig.fromBankingInformation(deps.productId, deps.productVersion, structuredClone(link.bankingInfo), link.userId, pin, link.tanMethodId, link.tanMediaName, link.customerId));
}

// ------------------------------------------------------------------ fetch statements
export interface FetchResult { rows: RawRow[]; perAccount: { key: string; rows: number; balance?: number }[] }

export async function fetchStatements(flow: Flow, client: Client, link: BankLink, opts: { today?: string } = {}): Promise<FetchResult> {
  const today = opts.today || todayISO();
  const upd = client.config.bankingInformation.upd?.bankAccounts || [];
  const rows: RawRow[] = [];
  const perAccount: FetchResult['perAccount'] = [];
  for (const acc of link.accounts.filter((a) => a.enabled)) {
    const ref = upd.find((u) => accountKey(u) === acc.key) || ({ accountNumber: acc.number, subAccountId: acc.subAccount, iban: acc.iban } as UpdAccount);
    flow.show({ kind: 'busy', text: tr('Загружаю операции: {name}{1}', { name: acc.name, '1': acc.iban ? ' · ' + acc.iban.slice(-4) : '' }) });
    const from = link.lastFetch ? addDays(link.lastFetch.slice(0, 10), -14) : addDays(today, -89);
    const r = await withTan(flow, client, await client.getAccountStatements(ref, new Date(from + 'T00:00:00')), (x, t) => client.getAccountStatementsWithTan(x, t));
    const txs = await toBankTx(r);
    const accRows = bankTxRows(txs, acc.account, acc.iban);
    rows.push(...accRows);
    let balance: number | undefined;
    try {
      if (client.canGetAccountBalance(ref)) {
        const b = await withTan(flow, client, await client.getAccountBalance(ref), (x, t) => client.getAccountBalanceWithTan(x, t));
        const v = b.balance?.balance;
        if (typeof v === 'number') { balance = Math.round(v * 100); acc.balance = balance; acc.balanceAt = nowIso(); }
      }
    } catch (e) { if (e instanceof CancelledError) throw e; /* balance is optional */ }
    perAccount.push({ key: acc.key, rows: accRows.length, balance });
  }
  link.bankingInfo = JSON.parse(JSON.stringify(client.config.bankingInformation));
  link.lastFetch = nowIso();
  link.lastError = undefined;
  return { rows, perAccount };
}

/** Prefer the bank's own documents (same parser as for files → same ids, no duplicates). */
async function toBankTx(r: StmtResp): Promise<BankTx[]> {
  const docs = r.rawDocuments || [];
  if (docs.length) {
    const out: BankTx[] = [];
    for (const d of docs) {
      const st = d.format === 'camt' ? parseCamt(d.content) : await parseMt940(d.content);
      out.push(...st.flatMap((s) => s.txs));
    }
    return out;
  }
  return (r.statements || []).flatMap((s: any) => (s.transactions || []).map((t: any) => fromLibTx(t, s.closingBalance?.currency || 'EUR')));
}
