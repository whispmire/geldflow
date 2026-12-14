// First-run setup, people, cards, balance, learning and household packs.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { parseStatementFile } from '../src/main/importers/statements';
import { buildPreview } from '../src/shared/matching';
import { commitImport, newTxn, undo, updateTxns } from '../src/shared/ops';
import { emptyDb, systemRules } from '../src/shared/defaults';
import {
  addPerson, applyPack, assignCard, cardsOf, exportPack, finishSetup, initials, learnFromHistory, parsePack, personId,
  removePerson, setBalanceNow, setupHousehold, unassignedCards,
} from '../src/shared/household';
import { classify, inputOf } from '../src/shared/rules';
import { buildLedger, balanceOn } from '../src/shared/ledger';
import { upgrade } from '../src/main/store';
import { migrateWorkbook } from '../src/main/migrate';
import type { Db, Rule } from '../src/shared/types';

const fx = (n: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', n)));
function importFile(db: Db, name: string) {
  const p = parseStatementFile(name, fx(name));
  commitImport(db, buildPreview(db, p.rows, { fileName: name, kind: p.kind, hash: 'h-' + name + db.imports.length }), {});
}
const couple = () => {
  const db = emptyDb('');
  setupHousehold(db, { people: [{ name: 'Anna' }, { name: 'Ben' }], banks: ['sparkasse', 'paypal'], paypalOwner: 1 });
  return db;
};

describe('fresh install', () => {
  it('starts with no people, no personal rules and the wizard open', () => {
    const db = emptyDb('');
    expect(db.people).toEqual([]);
    expect(db.setup?.done).toBe(false);
    expect(db.rules.every((r) => r.origin === 'system' && !r.card && !r.account)).toBe(true);
    expect(db.rules.filter((r) => r.setOwner).every((r) => r.setOwner === 'shared')).toBe(true);
  });

  it('ships no personal names in system rules', () => {
    const text = JSON.stringify(systemRules('x')).toLowerCase();
    for (const w of ['danylo', 'nataliia', 'ihro', 'crailsheim']) expect(text).not.toContain(w);
  });
});

describe('setup wizard', () => {
  it('creates two people with ids, initials and colors', () => {
    const db = couple();
    expect(db.people.map((p) => [p.id, p.name, p.short])).toEqual([['anna', 'Anna', 'A'], ['ben', 'Ben', 'B']]);
    expect(db.people[0].color).not.toBe(db.people[1].color);
    expect(db.accounts.map((a) => a.id)).toEqual(expect.arrayContaining(['sparkasse', 'paypal', 'cash']));
    expect(db.setup?.done).toBe(false);
    finishSetup(db);
    expect(db.setup?.done).toBe(true);
  });

  it('PayPal purchases belong to the PayPal owner', () => {
    const db = couple();
    importFile(db, 'paypal.csv');
    expect(db.txns.filter((t) => t.account === 'paypal' && t.amount < 0).every((t) => t.owner === 'ben')).toBe(true);
  });

  it('a single person owns everything', () => {
    const db = emptyDb('');
    setupHousehold(db, { people: [{ name: 'Clara' }], banks: ['dkb'] });
    importFile(db, 'dkb.csv');
    expect(db.txns.filter((t) => t.amount < 0).every((t) => t.owner === 'clara')).toBe(true);
  });

  it('refuses an empty name list', () => {
    expect(() => setupHousehold(emptyDb(''), { people: [{ name: '  ' }], banks: [] })).toThrow();
  });

  it('makes unique ids and initials for similar names', () => {
    expect(personId('Anna', ['anna'])).toBe('anna-2');
    expect(personId('Shared', [])).toBe('shared-2');
    expect(personId('Ölçü Ünal', [])).toBe('olcu-unal');
    expect(initials('Anna', ['A'])).toBe('AN');
    expect(initials('Anna Maria', ['A'])).toBe('AM');
  });

  it('never uses reserved owner ids for people', () => {
    expect(personId('half', [])).toBe('half-2');
    expect(personId('unknown', [])).toBe('unknown-2');
  });
});

describe('cards', () => {
  it('lists cards found in statements and assigns owners', () => {
    const db = couple();
    importFile(db, 'sparkasse.csv');
    expect(unassignedCards(db).map((c) => c.card).sort()).toEqual(['0', '15']);
    const r = assignCard(db, '15', 'anna', 'sparkasse');
    expect(r.changed).toBe(1);
    assignCard(db, '0', 'ben', 'sparkasse');
    const by = (a: number) => db.txns.find((t) => t.amount === a)!;
    expect(by(-2345).owner).toBe('anna');
    expect(by(-1290).owner).toBe('ben');
    expect(unassignedCards(db)).toEqual([]);
    expect(cardsOf(db).find((c) => c.card === '15')?.owner).toBe('anna');
  });

  it('future imports use the card rule', () => {
    const db = couple();
    assignCard(db, '15', 'anna', 'sparkasse');
    importFile(db, 'sparkasse.csv');
    expect(db.txns.find((t) => t.amount === -2345)!.owner).toBe('anna');
  });

  it('a hand-set owner is not overwritten by a card rule', () => {
    const db = couple();
    importFile(db, 'sparkasse.csv');
    const t = db.txns.find((x) => x.amount === -2345)!;
    updateTxns(db, [t.id], { owner: 'ben' });
    assignCard(db, '15', 'anna', 'sparkasse');
    expect(db.txns.find((x) => x.id === t.id)!.owner).toBe('ben');
  });

  it('card assignment can be undone', () => {
    const db = couple();
    importFile(db, 'sparkasse.csv');
    const before = db.txns.find((t) => t.amount === -2345)!.owner;
    assignCard(db, '15', 'anna', 'sparkasse');
    undo(db);
    expect(db.txns.find((t) => t.amount === -2345)!.owner).toBe(before);
    expect(db.rules.some((r) => r.card === '15' && r.origin === 'user')).toBe(false);
  });
});

describe('people later', () => {
  it('a second person can be added later; the first keeps old operations', () => {
    const db = emptyDb('');
    setupHousehold(db, { people: [{ name: 'Clara' }], banks: [] });
    importFile(db, 'dkb.csv');
    addPerson(db, 'Dora');
    expect(db.people.map((p) => p.id)).toEqual(['clara', 'dora']);
    expect(db.txns.filter((t) => t.amount < 0).every((t) => t.owner === 'clara')).toBe(true);
    const c = classify({ ...db, txns: [] }, { payee: 'Neuer Laden', memo: '', amount: -100, account: 'x' });
    expect(c.owner).toBe('unknown');
  });

  it('removing a person keeps operations and drops their rules', () => {
    const db = couple();
    importFile(db, 'sparkasse.csv');
    assignCard(db, '15', 'anna', 'sparkasse');
    removePerson(db, 'anna');
    expect(db.people.map((p) => p.id)).toEqual(['ben']);
    expect(db.txns.find((t) => t.amount === -2345)!.owner).toBe('unknown');
    expect(db.rules.some((r) => r.setOwner === 'anna')).toBe(false);
    expect(db.txns).toHaveLength(4);
  });
});

describe('balance', () => {
  it('today\'s balance sets the opening amount', () => {
    const db = couple();
    importFile(db, 'sparkasse.csv');
    setBalanceNow(db, 200000, '2026-03-31');
    expect(db.opening.date).toBe('2026-03-01');
    expect(balanceOn(buildLedger(db), '2026-03-31')).toBe(200000);
  });

  it('works without any operations', () => {
    const db = emptyDb('');
    setBalanceNow(db, 12345, '2026-05-10');
    expect(db.opening).toEqual({ date: '2026-05-01', amount: 12345 });
  });
});

describe('learning from history', () => {
  it('learns who usually pays at a merchant', () => {
    const db = couple();
    for (const d of ['2026-01-05', '2026-02-05', '2026-03-05']) {
      db.txns.push(newTxn({ date: d, amount: -1500, payee: 'Blumenladen Rose', memo: '', category: 'personal', owner: 'anna', account: 'cash', source: 'manual', locked: { owner: true } }));
    }
    const r = learnFromHistory(db);
    expect(r.created).toBe(1);
    const c = classify({ ...db, txns: [] }, { payee: 'Blumenladen Rose', memo: '', amount: -900, account: 'cash' });
    expect(c.owner).toBe('anna');
  });

  it('ignores merchants without a clear owner', () => {
    const db = couple();
    ['anna', 'ben', 'anna', 'ben'].forEach((o, i) => db.txns.push(newTxn({ date: `2026-0${i + 1}-02`, amount: -500, payee: 'Kiosk Eck', memo: '', category: 'personal', owner: o, account: 'cash', source: 'manual' })));
    expect(learnFromHistory(db).created).toBe(0);
  });
});

describe('household packs', () => {
  it('round-trips people, accounts and own rules without operations', () => {
    const db = couple();
    importFile(db, 'sparkasse.csv');
    assignCard(db, '15', 'anna', 'sparkasse');
    const text = JSON.stringify(exportPack(db));
    expect(text).not.toContain('TESTMARKT');
    const other = emptyDb('');
    const r = applyPack(other, parsePack(text));
    expect(r.people).toBe(2);
    expect(other.people.map((p) => p.name)).toEqual(['Anna', 'Ben']);
    expect(other.rules.some((x) => x.card === '15' && x.setOwner === 'anna')).toBe(true);
    expect(other.setup?.done).toBe(true);
  });

  it('rejects foreign JSON', () => {
    expect(() => parsePack('{"a":1}')).toThrow();
    expect(() => parsePack('not json')).toThrow();
  });

  it('applies subscription facts from the pack', () => {
    const db = emptyDb('');
    db.subscriptions.push({ id: 's1', name: 'Musterticket', match: '/musterticket/', amount: -4900, cycle: 'month', day: 1, owner: 'unknown', category: 'fixed', active: true, history: [], auto: true, confirmed: true });
    applyPack(db, { format: 'geldflow-household', version: 1, exportedAt: '', people: [], rules: [], subscriptions: [{ name: 'Musterticket', end: '2027-01-31', note: 'bis Januar' }] });
    expect(db.subscriptions[0]).toMatchObject({ end: '2027-01-31', note: 'bis Januar', amount: -4900 });
  });
});

describe('upgrade of 4.0 files', () => {
  it('keeps former personal system rules as the household\'s own rules', () => {
    const db = emptyDb('');
    db.people = [{ id: 'p1', name: 'P', short: 'P', color: '#000' }];
    delete db.setup;
    const old: Rule = { id: 'sys-card-15', name: 'Card 15', enabled: true, field: 'any', pattern: '', card: '15', setOwner: 'p1', origin: 'system', priority: 800, createdAt: '' };
    db.rules.push(old);
    upgrade(db, '');
    const kept = db.rules.find((r) => r.id === 'hh-card-15');
    expect(kept?.origin).toBe('user');
    expect(db.rules.some((r) => r.id === 'sys-card-15')).toBe(false);
    expect((db as Db).setup?.done).toBe(true);
  });

  it('is idempotent', () => {
    const db = couple();
    upgrade(db, '');
    const n = db.rules.length;
    upgrade(db, '');
    expect(db.rules.length).toBe(n);
  });
});

describe('migration from a GeldFlow 3 workbook', () => {
  it('takes people from the workbook instead of built-in names', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('März 2026');
    ws.getCell('A1').value = 'Saldo';
    ws.getCell('B1').value = 'Datum';
    ws.getCell('C1').value = 'Lebensmittel';
    ws.getCell('D1').value = 'Einnahmen';
    ws.getCell('A2').value = 1000;
    ws.getCell('B2').value = new Date(Date.UTC(2026, 2, 2));
    ws.getCell('C2').value = 12.5;
    ws.getCell('C2').note = '02.03.2026 · 12,50 € · Lebensmitteleinkauf bei Testmarkt.';
    ws.getCell('B3').value = new Date(Date.UTC(2026, 2, 5));
    ws.getCell('C3').value = 30;
    ws.getCell('C3').note = '05.03.2026 · 20,00 € · Einkauf bei Biomarkt.\n05.03.2026 · 10,00 € · Einkauf bei Bäckerei.';
    ws.getCell('D3').value = 1500;
    const pe = wb.addWorksheet('Personen');
    const row = (r: number, d: number, who: string, amount: number, ref: string) => {
      pe.getCell(r, 2).value = new Date(Date.UTC(2026, 2, d));
      pe.getCell(r, 3).value = who;
      pe.getCell(r, 4).value = amount;
      pe.getCell(r, 8).value = ref;
    };
    row(6, 2, 'Eva', -12.5, 'C2');
    row(7, 5, 'Finn', -20, 'C3');
    row(8, 5, 'Gemeinsam', -10, 'C3');
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gf-')), 'Geldflow.xlsx');
    await wb.xlsx.writeFile(file);
    const r = await migrateWorkbook({ kind: 'xlsx', file });
    expect(r.db.people.map((p) => p.name)).toEqual(['Eva', 'Finn']);
    expect(r.db.setup?.done).toBe(true);
    const owner = (a: number) => r.db.txns.find((t) => t.amount === a)!.owner;
    expect(owner(-1250)).toBe('eva');
    expect(owner(-2000)).toBe('finn');
    expect(owner(-1000)).toBe('shared');
    expect(r.db.opening.amount).toBe(100000);
    expect(r.endBalance).toBe(100000 - 1250 - 3000 + 150000);
  });
});

describe('classification stays generic', () => {
  it('categorizes common German merchants without knowing the household', () => {
    const db = emptyDb('');
    const cat = (payee: string, amount = -1000) => classify(db, inputOf({ payee, memo: '', amount, account: 'x' } as any)).category;
    expect(cat('REWE Markt GmbH')).toBe('food');
    expect(cat('dm-drogerie markt')).toBe('care');
    expect(cat('Stadtwerke Musterstadt')).toBe('fixed');
    expect(cat('IKEA Deutschland')).toBe('home');
    expect(cat('Netflix.com')).toBe('fixed');
  });
});
