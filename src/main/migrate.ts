// Migration of GeldFlow 2.x / 3.x data (Excel workbook with month sheets,
// per-cell comments with the individual bookings, "Personen" and "Import" sheets).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import ExcelJS from 'exceljs';
import type { Db, Obligation, Person, Txn } from '../shared/types';
import { HALF, SHARED, UNKNOWN } from '../shared/types';
import { applyPack, initials, learnFromHistory, personId, type HouseholdPack } from '../shared/household';
import { PERSON_COLORS } from '../shared/defaults';
import { emptyDb, DEFAULT_CATEGORIES } from '../shared/defaults';
import { classify, inputOf } from '../shared/rules';
import { addDays, clean, dateDe, evalSimpleFormula, isValidISO, MONTHS_DE, monthOf, nowIso, pad, parseCents, prettyPayee, uid } from '../shared/util';
import { findRefundOrigin } from '../shared/matching';
import { detectSubscriptions } from '../shared/subscriptions';

export interface LegacySource { kind: 'xlsx' | 'html'; file: string; mtime: number; label: string }

const home = os.homedir();
const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');

function listFiles(dir: string, re: RegExp, depth = 0): string[] {
  const out: string[] = [];
  let ents: fs.Dirent[] = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isFile() && re.test(e.name)) out.push(p);
    else if (e.isDirectory() && depth > 0 && !/^(node_modules|\.git|AppData|\$Recycle)/i.test(e.name)) out.push(...listFiles(p, re, depth - 1));
  }
  return out;
}

/** Find data of previous GeldFlow versions, newest first. */
export function findLegacySources(): LegacySource[] {
  const out: LegacySource[] = [];
  const add = (kind: LegacySource['kind'], file: string, label: string) => {
    try { out.push({ kind, file, mtime: fs.statSync(file).mtimeMs, label }); } catch { /* ignore */ }
  };
  for (const dir of [path.join(home, 'Geldflow', 'Backups'), path.join(local, 'Geldflow', 'Versions'), path.join(local, 'Geldflow'), path.join(home, 'Documents', 'Geldflow'), path.join(home, 'Documents')]) {
    for (const f of listFiles(dir, /^(GF-\d{8}-\d{8}-\d{6}|Geldflow.*|Familienhaushalt.*|Haushalt.*)\.xlsx$/i)) add('xlsx', f, 'Книга Geldflow 2/3');
  }
  for (const dir of [path.join(home, 'Downloads'), path.join(home, 'Documents'), path.join(home, 'Desktop')]) {
    for (const f of listFiles(dir, /^Geldflow\.html$/i, 2)) add('html', f, 'Geldflow 2.x (HTML со встроенной книгой)');
  }
  const seen = new Set<string>();
  return out.filter((s) => (seen.has(s.file.toLowerCase()) ? false : (seen.add(s.file.toLowerCase()), true))).sort((a, b) => b.mtime - a.mtime);
}

/** Choose the best source: newest workbook; HTML only when no workbook exists. */
export function bestSource(list = findLegacySources()): LegacySource | undefined {
  return list.find((s) => s.kind === 'xlsx') || list.find((s) => s.kind === 'html');
}

async function loadWorkbook(src: { kind: string; file: string }): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  if (src.kind === 'html') {
    const html = fs.readFileSync(src.file, 'utf8');
    const m = html.match(/<script id="data" type="application\/octet-stream">([\s\S]*?)<\/script>/);
    if (!m) throw new Error('В HTML нет встроенной книги');
    await wb.xlsx.load(Buffer.from(m[1].trim(), 'base64') as any);
  } else {
    await wb.xlsx.readFile(src.file);
  }
  return wb;
}

const GERMAN_CAT: Record<string, string> = {
  'Einnahmen': 'income', 'Monatliche Zahlungen': 'fixed', 'Lebensmittel': 'food', 'Körperpflege': 'care', 'Haushaltsbedarf': 'home',
  'Persönliche Ausgaben': 'personal', 'Gesundheit': 'health', 'Kleidung & Accessoires': 'clothes', 'Besondere Anlässe': 'events',
  'Schulden': 'debts', 'Bildung & Kurse': 'education', 'Ersparnisse': 'savings',
};

function cellNumber(v: any): number | null {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Math.round(v * 100);
  if (typeof v === 'object') {
    if ('formula' in v || 'sharedFormula' in v) {
      const e = evalSimpleFormula(String(v.formula || ''));
      if (e != null) return e;
      if (typeof v.result === 'number') return Math.round(v.result * 100);
      return null;
    }
    if ('result' in v && typeof v.result === 'number') return Math.round(v.result * 100);
    if ('richText' in v) return parseCents(v.richText.map((r: any) => r.text).join(''));
  }
  if (typeof v === 'string') return v.startsWith('=') ? evalSimpleFormula(v) : parseCents(v);
  return null;
}

function cellText(v: any): string {
  if (v == null) return '';
  if (typeof v === 'object' && 'richText' in v) return v.richText.map((r: any) => r.text).join('');
  if (typeof v === 'object' && 'result' in v) return String(v.result ?? '');
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function noteText(cell: ExcelJS.Cell): string {
  const n: any = (cell as any).note;
  if (!n) return '';
  if (typeof n === 'string') return n;
  if (n.texts) return n.texts.map((t: any) => t.text).join('');
  return '';
}

function dateOfCell(v: any): string {
  if (v instanceof Date) return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  if (typeof v === 'number') return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
  return '';
}

/** "Lebensmitteleinkauf bei Greiner. Einzelartikel…" → "Greiner"; "PayPal – Apple Services (Zahlung)." → "Apple Services" */
export function merchantFromText(t: string): string {
  const s = clean(t).replace(/^Vorgemerkt\.\s*/i, '');
  let m = s.match(/^PayPal\s+[–-]\s+(.+?)\s*\([^)]*\)/i);
  if (m) return m[1];
  m = s.match(/\b(?:bei|von|an|der|des)\s+(?:der|die|das|dem|den)?\s*((?!einem\b|einer\b|eines\b|einen\b)[A-Za-zÄÖÜäöü0-9][^.,;]{1,60}?)(?:\s+(?:über|via|laut|mit|zu|im|in)\b|[.,;]|$)/);
  if (m) return m[1].replace(/\s+für\s+\d.*$/, '');
  if (/bargeld|geldautomat/i.test(s)) return 'Наличные';
  m = s.match(/^([^.]{2,60})\./);
  return m ? m[1] : s.slice(0, 60);
}

interface NoteLine { date: string; amount: number; credit: boolean; text: string }

/** Note lines: "02.11.2026 · 27,78 € · text" ("+x" marks a credit). */
export function parseNote(note: string): NoteLine[] {
  const out: NoteLine[] = [];
  for (const raw of note.split(/\r?\n/)) {
    const m = raw.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})\s*·\s*([+\-−]?)\s*([\d.]+,\d{2})\s*€\s*·\s*(.*)$/);
    if (!m) continue;
    const y = m[3].length === 2 ? '20' + m[3] : m[3];
    const iso = `${y}-${pad(+m[2])}-${pad(+m[1])}`;
    const a = parseCents(m[5]);
    if (!isValidISO(iso) || a == null) continue;
    out.push({ date: iso, amount: Math.abs(a), credit: m[4] === '+', text: m[6].trim() });
  }
  return out;
}

export interface MigrationResult { db: Db; warnings: string[]; months: number; txns: number; endBalance: number }

export async function migrateWorkbook(src: { kind: 'xlsx' | 'html'; file: string }, pack?: HouseholdPack | null): Promise<MigrationResult> {
  const wb = await loadWorkbook(src);
  const db = emptyDb(home);
  if (pack) { applyPack(db, pack); db.history = []; }
  db.categories = structuredClone(DEFAULT_CATEGORIES);
  const warnings: string[] = [];
  const now = nowIso();
  const monthSheets: { ws: ExcelJS.Worksheet; key: string }[] = [];
  for (const ws of wb.worksheets) {
    const m = ws.name.match(/^(\S+)\s+(\d{4})$/);
    if (!m) continue;
    const mi = MONTHS_DE.indexOf(m[1]);
    if (mi < 0) continue;
    monthSheets.push({ ws, key: `${m[2]}-${pad(mi + 1)}` });
  }
  if (!monthSheets.length) throw new Error('В книге нет листов месяцев (например «November 2026»).');
  monthSheets.sort((a, b) => a.key.localeCompare(b.key));

  const txns: Txn[] = [];
  const cellIndex = new Map<string, Txn[]>(); // "2026-11:K21" → txns
  const claimed = new Set<Txn>();
  const mk = (p: Partial<Txn> & Pick<Txn, 'date' | 'amount' | 'category'>): Txn => ({
    id: uid('t-'), payee: '', memo: '', owner: UNKNOWN, account: 'excel', status: 'booked', source: 'migration', createdAt: now, updatedAt: now, ...p,
  });

  let opening: number | null = null;
  for (const { ws, key } of monthSheets) {
    const colCat = new Map<number, string>();
    let nameColSavings = 0, amtColSavings = 0, nameColFixed = 0, amtColFixed = 0, dateCol = 0;
    ws.getRow(1).eachCell((c, col) => {
      const t = cellText(c.value).trim();
      if (t === 'Datum') dateCol = col;
      else if (t === 'Ersparnisse') nameColSavings = col;
      else if (t === '€') amtColSavings = col;
      else if (t === 'Monatliche Zahlungen') nameColFixed = col;
      else if (t === '€ 2') amtColFixed = col;
      else if (GERMAN_CAT[t]) colCat.set(col, GERMAN_CAT[t]);
    });
    if (amtColSavings) colCat.set(amtColSavings, 'savings');
    if (amtColFixed) colCat.set(amtColFixed, 'fixed');
    if (!dateCol) { warnings.push(`Лист «${ws.name}»: нет столбца Datum`); continue; }
    if (opening == null) {
      const a2 = cellNumber(ws.getCell('A2').value);
      if (a2 != null) { opening = a2; db.opening = { date: key + '-01', amount: a2 }; }
    }
    ws.eachRow((row, r) => {
      if (r < 2) return;
      const rowDate = dateOfCell(row.getCell(dateCol).value);
      if (!rowDate) return;
      for (const [col, cat] of colCat) {
        const cell = row.getCell(col);
        const total = cellNumber(cell.value);
        if (total == null || total === 0) continue;
        const ref = cell.address;
        const label = col === amtColFixed && nameColFixed ? cellText(row.getCell(nameColFixed).value).trim()
          : col === amtColSavings && nameColSavings ? cellText(row.getCell(nameColSavings).value).trim() : '';
        const expected = cat === 'income' ? total : -total; // expense columns hold positive outflows
        const made: Txn[] = [];
        let lineSum = 0;
        for (const l of parseNote(noteText(cell))) {
          const amount = cat === 'income' ? l.amount : l.credit ? l.amount : -l.amount;
          const t = mk({ date: l.date, amount, category: cat, payee: label || merchantFromText(l.text), memo: l.text });
          if (/^Vorgemerkt\./i.test(l.text)) t.note = 'В выписке было «vorgemerkt»';
          made.push(t);
          lineSum += amount;
        }
        if (!made.length) {
          made.push(mk({ date: rowDate, amount: expected, category: cat, payee: label || 'Запись из Excel', memo: `Ячейка ${ref} листа «${ws.name}»` }));
        } else if (lineSum !== expected) {
          made.push(mk({ date: rowDate, amount: expected - lineSum, category: cat, payee: label || 'Корректировка', memo: `Разница между ячейкой ${ref} и примечанием`, review: 'Корректировка из Excel — проверьте' }));
          warnings.push(`${ws.name} ${ref}: ячейка ${(expected / 100).toFixed(2)} € ≠ примечание ${(lineSum / 100).toFixed(2)} €`);
        }
        for (const t of made) {
          if (monthOf(t.date) !== key) { t.note = (t.note ? t.note + ' · ' : '') + `дата в выписке ${dateDe(t.date)}`; t.date = rowDate; }
        }
        cellIndex.set(key + ':' + ref, made);
        txns.push(...made);
      }
    });
  }
  if (opening == null) warnings.push('Начальный остаток не найден — установлен 0 €');

  // --- Personen sheet: owners + external ids
  // people come from the workbook itself (column "Person" of the Personen sheet)
  const personen = wb.getWorksheet('Personen');
  const SPECIAL: Record<string, string> = { gemeinsam: SHARED, gemeinsame: SHARED, beide: SHARED, общие: SHARED, '50/50': HALF, halb: HALF, пополам: HALF };
  const personMap: Record<string, string> = {};
  const resolvePerson = (name: string): string | undefined => {
    const n = name.trim();
    if (!n || /^(unbekannt|unknown|—|-|\?)$/i.test(n)) return undefined;
    if (SPECIAL[n.toLowerCase()]) return SPECIAL[n.toLowerCase()];
    if (personMap[n]) return personMap[n];
    let p: Person | undefined = db.people.find((x) => x.name.toLowerCase() === n.toLowerCase() || x.id === n.toLowerCase());
    if (!p) {
      p = { id: personId(n, db.people.map((x) => x.id)), name: n, short: initials(n, db.people.map((x) => x.short)), color: PERSON_COLORS[db.people.length % PERSON_COLORS.length] };
      db.people.push(p);
    }
    return (personMap[n] = p.id);
  };
  personen?.eachRow((row, r) => {
    if (r < 6) return;
    const date = dateOfCell(row.getCell(2).value);
    const person = cellText(row.getCell(3).value).trim();
    const amount = cellNumber(row.getCell(4).value);
    const ref = cellText(row.getCell(8).value).trim();
    const id = cellText(row.getCell(10).value).trim();
    if (!date || !ref || amount == null) return;
    const list = cellIndex.get(monthOf(date) + ':' + ref) || [];
    const t = list.find((x) => x.amount === amount && x.date === date && !claimed.has(x)) || list.find((x) => x.amount === amount && !claimed.has(x));
    if (!t) return;
    claimed.add(t);
    if (id.startsWith('T:')) t.extIds = [...(t.extIds || []), id.slice(2)];
    const who = resolvePerson(person);
    if (who) { t.owner = who; t.locked = { ...t.locked, owner: true }; }
    if (id.startsWith('T:PP-')) t.account = 'paypal';
  });

  // --- Import sheet: PayPal ids and open "pay later" purchases
  const obligations: Obligation[] = [];
  const imp = wb.getWorksheet('Import');
  imp?.eachRow((row, r) => {
    if (r < 8) return;
    const date = dateOfCell(row.getCell(2).value);
    const name = cellText(row.getCell(3).value).trim();
    const amount = cellNumber(row.getCell(4).value);
    const cat = GERMAN_CAT[cellText(row.getCell(5).value).trim()] || 'personal';
    const status = cellText(row.getCell(6).value).trim();
    const source = cellText(row.getCell(7).value).trim();
    const bookedOn = dateOfCell(row.getCell(8).value);
    const ref = cellText(row.getCell(9).value).trim();
    const id = cellText(row.getCell(10).value).trim();
    const op = cellText(row.getCell(11).value).trim();
    if (!date || amount == null || !id) return;
    if (status === 'Offen' || /käuferkredit/i.test(op)) {
      if (txns.some((t) => t.extIds?.includes(id))) return;
      const t = mk({ date, amount, category: cat, payee: prettyPayee(name), memo: `PayPal · ${op} · ещё не списано с банка`, account: 'paypal', extIds: [id], excluded: true, excludeReason: 'paylater' });
      txns.push(t);
      obligations.push({ id: uid('ob-'), kind: 'paylater', title: `${prettyPayee(name)} · PayPal «Später bezahlen»`, counterparty: 'PayPal', amount, settled: 0, created: date, due: addDays(date, 30), owner: UNKNOWN, linkedTxn: t.id, settlements: [], status: 'open', auto: true, note: 'Перенесено из Geldflow 3' });
      return;
    }
    if (!ref || !bookedOn) return;
    const list = cellIndex.get(monthOf(bookedOn) + ':' + ref) || [];
    const t = list.find((x) => x.amount === amount && !(x.extIds || []).some((e) => e.startsWith('PP-')));
    if (t) { t.extIds = [...(t.extIds || []), id]; if (source === 'PayPal') t.account = 'paypal'; }
  });

  db.txns = txns;
  db.obligations = obligations;

  // --- owners & clean payees via the rule engine (the Excel column decides the category)
  for (const t of db.txns) {
    const c = classify(db, inputOf(t));
    if (!t.locked?.owner) t.owner = c.owner;
    if (c.payee === 'Claude') { t.payee = 'Claude'; t.category = t.category === 'personal' ? 'fixed' : t.category; }
    else if (!(t.category === 'fixed' && t.payee)) t.payee = c.payee;
    t.why = 'перенесено из Excel' + (c.owner !== UNKNOWN && c.why ? ' · ' + c.why : '');
  }
  // --- link refunds to purchases
  for (const t of db.txns) {
    if (t.amount <= 0 || t.category === 'income' || t.excluded) continue;
    const orig = findRefundOrigin({ ...db, txns: db.txns.filter((x) => x.date <= t.date && x !== t) }, t, t.payee);
    if (orig) { t.refundOf = orig.id; if (!t.locked?.owner) t.owner = orig.owner; }
  }
  // --- paylater obligations belong to whoever made the purchase
  for (const ob of db.obligations) { const t = db.txns.find((x) => x.id === ob.linkedTxn); if (t) ob.owner = t.owner; }
  // --- subscriptions; facts the household recorded (end dates, notes) come from its pack
  db.subscriptions = detectSubscriptions(db).map((s) => ({ ...s, confirmed: true }));
  if (pack?.subscriptions?.length) { applyPack(db, { ...pack, people: [], accounts: [], categories: [], rules: [] }); }
  // --- learn "who usually pays here" from the owners recorded in the workbook
  learnFromHistory(db, { minCount: 3, categories: false });
  db.history = [];
  db.setup = { done: db.people.length > 0, at: now, mode: 'migration' };

  const months = monthSheets.length;
  const end = db.opening.amount + db.txns.filter((t) => !t.excluded).reduce((a, t) => a + t.amount, 0);
  db.migration = { from: src.kind === 'html' ? 'Geldflow 2.x (HTML)' : 'Geldflow 2/3 (Excel)', at: now, file: src.file, txns: db.txns.length, months, endBalance: end, warnings };
  return { db, warnings, months, txns: db.txns.length, endBalance: end };
}
