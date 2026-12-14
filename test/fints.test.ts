// FinTS conversation (src/main/fints/session.ts) against a fake bank: TAN methods,
// pushTAN polling, TAN entry, account choice, statements via CAMT, balance, errors.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { Flow, CancelledError, bankError, connect, fetchStatements, reopen, type Deps } from '../src/main/fints/session';
import type { FintsStep } from '../src/shared/types';

const camt = fs.readFileSync(path.join(__dirname, 'fixtures', 'camt053.xml'), 'utf8');
const ok = { success: true, requiresTan: false, bankAnswers: [{ code: 20, text: 'OK' }] };

const ACCOUNTS = [
  { accountNumber: '1234567', subAccountId: '', iban: 'DE89370400440532013000', holder1: 'Anna Beispiel', product: 'Girokonto' },
  { accountNumber: '7654321', subAccountId: '', iban: 'DE02120300000000202051', holder1: 'Anna Beispiel', product: 'Sparkonto' },
];

function fakeLib(opts: { tanOnStatements?: 'decoupled' | 'tan'; failLogin?: boolean; methods?: any[] } = {}) {
  const calls: string[] = [];
  const methods = opts.methods || [
    { id: 923, name: 'pushTAN 2.0', isDecoupled: true, activeTanMedia: [], tanMediaRequirement: 0, decoupled: { maxStatusRequests: 60, waitingSecondsBeforeFirstStatusRequest: 1, waitingSecondsBetweenStatusRequests: 1 } },
    { id: 912, name: 'chipTAN optisch', isDecoupled: false, activeTanMedia: ['Karte 1', 'Karte 2'], tanMediaRequirement: 2 },
  ];
  let pendingPolls = 0;
  class Client {
    config: any;
    constructor(c: any) { this.config = c; }
    selectTanMethod(id: number) { calls.push('method:' + id); this.config.selectedTanMethod = methods.find((m) => m.id === id); return this.config.selectedTanMethod; }
    selectTanMedia(n: string) { calls.push('media:' + n); }
    canGetTanMedia() { return true; }
    async getTanMedia() { return { ...ok, tanMediaList: ['Karte 1', 'Karte 2'] }; }
    async synchronize() {
      calls.push('sync');
      if (opts.failLogin) return { success: false, requiresTan: false, bankAnswers: [{ code: 9931, text: 'Anmeldename oder PIN ist falsch.' }] };
      this.config.availableTanMethods = methods;
      if (this.config.selectedTanMethod) {
        this.config.bankingInformation.upd = { bankAccounts: ACCOUNTS };
        if (this.config.selectedTanMethod.isDecoupled) { pendingPolls = 2; return { ...ok, requiresTan: true, tanReference: 'R1', tanChallenge: 'Bitte in der S-pushTAN-App freigeben' }; }
      }
      return ok;
    }
    async synchronizeWithTan(ref: string) { calls.push('syncTan:' + ref); return --pendingPolls > 0 ? { ...ok, requiresTan: true, tanReference: ref } : ok; }
    canGetAccountStatements() { return true; }
    async getAccountStatements(a: any, from?: Date) {
      calls.push(`stmt:${a.accountNumber}:${from ? `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-${String(from.getDate()).padStart(2, '0')}` : ''}`);
      if (opts.tanOnStatements === 'tan') return { ...ok, requiresTan: true, tanReference: 'S1', tanChallenge: 'TAN für Umsatzabfrage', statements: [] };
      return { ...ok, statements: [], rawDocuments: [{ format: 'camt', content: camt }] };
    }
    async getAccountStatementsWithTan(ref: string, tan?: string) {
      calls.push(`stmtTan:${ref}:${tan}`);
      return { ...ok, statements: [], rawDocuments: [{ format: 'camt', content: camt }] };
    }
    canGetAccountBalance() { return true; }
    async getAccountBalance() { return { ...ok, balance: { balance: 2913.51, date: new Date(), currency: 'EUR' } }; }
    async getAccountBalanceWithTan() { return ok; }
  }
  const lib = {
    FinTSConfig: {
      forFirstTimeUse: (pid: string, _ver: string, url: string, blz: string, user: string, pin: string) => { calls.push(`config:${pid}:${blz}:${user}:${pin ? 'pin' : 'nopin'}`); return { bankingInformation: { systemId: 'SYS1', bpd: { url } }, availableTanMethods: [] }; },
      fromBankingInformation: (_pid: string, _v: string, info: any, user: string, _pin: string, tm?: number) => { calls.push(`reopen:${user}:${tm}`); return { bankingInformation: info, availableTanMethods: methods, selectedTanMethod: methods.find((m) => m.id === tm) }; },
    },
    FinTSClient: Client,
  };
  return { deps: { lib, productId: 'TESTPRODUCT', productVersion: '4.2' } as unknown as Deps, calls };
}

/** Run a flow with a scripted user: answer(step) returns what the user would choose. */
function drive(answer: (s: FintsStep) => unknown) {
  const steps: FintsStep[] = [];
  const flow: Flow = new Flow((s) => {
    steps.push(s);
    if (s.kind === 'busy') return;
    const v = answer(s);
    if (v !== undefined) setTimeout(() => flow.answer(v), 0);
  });
  return { flow, steps };
}

const params = { blz: '62250030', url: 'https://banking-bw2.s-fints-pt-bw.de/fints30', userId: 'anna123', pin: 'geheim' };

describe('FinTS connect', () => {
  it('pushTAN: choose method, wait for app approval, choose accounts, save link without PIN', async () => {
    const { deps, calls } = fakeLib();
    const { flow, steps } = drive((s) => (s.kind === 'tanMethod' ? 923 : s.kind === 'accounts' ? [s.accounts[0].key] : s.kind === 'tan' ? 'confirmed' : undefined));
    const { link } = await connect(flow, deps, params);
    expect(steps.map((s) => s.kind)).toEqual(['busy', 'tanMethod', 'busy', 'tan', 'accounts']);
    expect((steps[3] as any).decoupled).toBe(true);
    expect(calls).toContain('method:923');
    expect(calls.filter((c) => c.startsWith('syncTan'))).toHaveLength(2);
    expect(link).toMatchObject({ blz: '62250030', bankName: 'Kreissparkasse Schwäbisch Hall-Crailsheim', userId: 'anna123', tanMethodId: 923 });
    expect(link.accounts.map((a) => [a.iban, a.enabled, a.account])).toEqual([['DE89370400440532013000', true, 'sparkasse'], ['DE02120300000000202051', false, 'sparkasse']]);
    expect(JSON.stringify(link)).not.toContain('geheim');
  });

  it('chipTAN with two cards: asks for the TAN medium', async () => {
    const { deps, calls } = fakeLib();
    const { flow, steps } = drive((s) => (s.kind === 'tanMethod' ? 912 : s.kind === 'tanMedia' ? 'Karte 2' : s.kind === 'accounts' ? s.accounts.map((a) => a.key) : undefined));
    const { link } = await connect(flow, deps, params);
    expect(steps.some((s) => s.kind === 'tanMedia')).toBe(true);
    expect(calls).toContain('media:Karte 2');
    expect(link.tanMediaName).toBe('Karte 2');
    expect(link.accounts.every((a) => a.enabled)).toBe(true);
  });

  it('wrong PIN: readable error from the bank answer', async () => {
    const { deps } = fakeLib({ failLogin: true });
    const { flow } = drive(() => undefined);
    await expect(connect(flow, deps, params)).rejects.toThrow(/проверьте логин и PIN.*9931/);
  });

  it('checks input before contacting the bank; needs a product registration', async () => {
    const { deps, calls } = fakeLib();
    const { flow } = drive(() => undefined);
    await expect(connect(flow, deps, { ...params, blz: '123' })).rejects.toThrow(/8 цифр/);
    await expect(connect(flow, deps, { ...params, url: 'http://x' })).rejects.toThrow(/https/);
    await expect(connect(flow, deps, { ...params, pin: '' })).rejects.toThrow(/PIN/);
    await expect(connect(flow, { ...deps, productId: '' }, params)).rejects.toThrow(/регистрации/);
    expect(calls).toHaveLength(0);
  });

  it('cancel while waiting for a choice', async () => {
    const { deps } = fakeLib();
    const { flow } = drive((s) => { if (s.kind === 'tanMethod') setTimeout(() => flow.cancel(), 0); return undefined; });
    await expect(connect(flow, deps, params)).rejects.toBeInstanceOf(CancelledError);
  });
});

describe('FinTS statements', () => {
  it('fetch: TAN entry, CAMT documents parsed like files, balance, link updated', async () => {
    const { deps, calls } = fakeLib({ tanOnStatements: 'tan', methods: [{ id: 912, name: 'chipTAN', isDecoupled: false, activeTanMedia: [], tanMediaRequirement: 0 }] });
    const link = {
      id: 'b1', blz: '62250030', bankName: 'Sparkasse', url: params.url, userId: 'anna123', tanMethodId: 912, createdAt: '',
      bankingInfo: { systemId: 'SYS1', upd: { bankAccounts: ACCOUNTS } },
      accounts: [{ key: '1234567/', iban: 'DE89370400440532013000', number: '1234567', name: 'Giro', holder: '', account: 'sparkasse', enabled: true }],
    };
    const client = reopen(deps, link as any, 'geheim');
    const { flow, steps } = drive((s) => (s.kind === 'tan' ? ' 123456 ' : undefined));
    const r = await fetchStatements(flow, client, link as any, { today: '2026-12-01' });
    expect(calls).toContain('reopen:anna123:912');
    expect(calls).toContain('stmt:1234567:2026-09-03');
    expect(calls).toContain('stmtTan:S1:123456');
    expect(steps.find((s) => s.kind === 'tan')).toMatchObject({ challenge: 'TAN für Umsatzabfrage', decoupled: false });
    expect(r.rows).toHaveLength(6);
    expect(r.rows.every((x) => x.account === 'sparkasse')).toBe(true);
    expect(r.perAccount[0]).toMatchObject({ rows: 6, balance: 291351 });
    expect(link.accounts[0]).toMatchObject({ balance: 291351 });
    expect((link as any).lastFetch).toBeTruthy();
    // next time: only the last two weeks before the previous fetch
    (link as any).lastFetch = '2026-12-01T10:00:00Z';
    await fetchStatements(flow, client, link as any, { today: '2026-12-10' });
    expect(calls).toContain('stmt:1234567:2026-11-17');
  });

  it('bank error texts are explained', () => {
    expect(bankError({ success: false, requiresTan: false, bankAnswers: [{ code: 9078, text: 'Produkt nicht registriert' }] })).toMatch(/регистрацию программы/);
    expect(bankError({ success: false, requiresTan: false, bankAnswers: [], error: { message: 'fetch failed' } })).toMatch(/Нет соединения/);
    expect(bankError({ success: false, requiresTan: false, bankAnswers: [{ code: 9050, text: 'Teilweise fehlerhaft' }, { code: 3920, text: 'Info' }] })).toBe('Teilweise fehlerhaft (9050)');
  });
});
