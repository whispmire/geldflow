import type { ImportKind, RawRow } from '../../shared/types';
import { clean, hash, parseCents, parseDate } from '../../shared/util';
import { decodeText, findHeader, getter, headKey, parseCsv } from './csv';

export interface ParseResult {
  kind: ImportKind;
  rows: RawRow[];
  warnings: string[];
}

const PP_HEADS = ['datum', 'date', 'uhrzeit', 'time', 'name', 'typ', 'type', 'status', 'wahrung', 'currency', 'brutto', 'gross', 'netto', 'net', 'transaktionscode', 'transactionid', 'guthaben', 'balance'];
const SK_HEADS = ['auftragskonto', 'buchungstag', 'valutadatum', 'buchungstext', 'verwendungszweck', 'beguenstigterzahlungspflichtiger', 'betrag', 'waehrung', 'info', 'kontonummeriban', 'glaeubigerid', 'mandatsreferenz'];
const GENERIC_HEADS = [...new Set([...PP_HEADS, ...SK_HEADS, 'buchungsdatum', 'empfanger', 'auftraggeber', 'umsatz', 'amount', 'description', 'payee', 'sollhaben', 'soll', 'haben'])];

// PayPal service movements — never spending on their own.
const PP_SERVICE = /bankgutschrift|bankeinzahlung|von nutzer eingeleitete abbuchung|nutzerinitiierte abbuchung|bank deposit|bank funding|withdrawal|abbuchung auf bankkonto|wahrungsumrechnung|währungsumrechnung|currency conversion|credit card (deposit|withdrawal)|kreditkartengutschrift|autorisierung|authorization|hold on|einbehaltung|freigabe|guthabenaufladung|bankkontoabbuchung|general authorization|reserve/i;
const PP_CREDIT = /kauferkredit|käuferkredit|paypal credit|spater bezahlen|später bezahlen|pay later|pay in 30|in 30 tagen|ratenzahlung|pay in 3|bezahlung in raten/i;
const CANCELLED = /storniert|abgelehnt|abgebrochen|denied|canceled|cancelled|voided|failed|reversed|nicht abgeschlossen/i;
const PENDING = /vorgemerkt|ausstehend|pending|offen|in bearbeitung/i;

export function parseStatementFile(name: string, buf: Uint8Array): ParseResult {
  const text = decodeText(buf);
  const rows = parseCsv(text);
  const ppHead = findHeader(rows, PP_HEADS);
  const skHead = findHeader(rows, SK_HEADS);
  if (skHead >= 0 && rows[skHead].some((c) => /auftragskonto|buchungstag/i.test(headKey(c)))) return parseSparkasse(rows, skHead, name);
  if (ppHead >= 0 && rows[ppHead].some((c) => /transaktionscode|transactionid|brutto|gross/.test(headKey(c)))) return parsePayPal(rows, ppHead, name);
  const gh = findHeader(rows, GENERIC_HEADS);
  if (gh >= 0) return parseGeneric(rows, gh, name);
  throw new Error('Не удалось распознать формат CSV. Поддерживаются выписки PayPal и Sparkasse (CSV-CAMT / MT940).');
}

// ---------------------------------------------------------------- PayPal CSV
function parsePayPal(all: string[][], h: number, file: string): ParseResult {
  const head = all[h];
  const warnings: string[] = [];
  const us = head.some((c) => headKey(c) === 'date') && all.slice(h + 1, h + 6).some((r) => /\//.test(r[0] || ''));
  type PP = RawRow & { code: string; rel: string; typeText: string; status: string; cur: string; raw: string[] };
  const list: PP[] = [];
  for (let i = h + 1; i < all.length; i++) {
    const r = all[i];
    const g = getter(head, r);
    const date = parseDate(g('datum', 'date'), us);
    const amount = parseCents(g('brutto', 'gross', 'betrag', 'amount')) ?? parseCents(g('netto', 'net'));
    if (!date || amount == null) { if (r.join('').trim()) warnings.push(`Строка ${i + 1}: не распознаны дата или сумма`); continue; }
    const name = clean(g('name', 'empfangername', 'recipient'));
    const typeText = clean(g('typ', 'type', 'beschreibung', 'description'));
    const status = clean(g('status'));
    const code = clean(g('transaktionscode', 'transactionid', 'transaktionsid'));
    const rel = clean(g('zugehorigertransaktionscode', 'referencetxnid', 'zugehoerigertransaktionscode', 'referencetransactionid'));
    const cur = (g('wahrung', 'waehrung', 'currency') || 'EUR').toUpperCase();
    const item = clean(g('artikelbezeichnung', 'itemtitle', 'betreff', 'subject', 'hinweis', 'note'));
    list.push({
      date, amount, payee: name || typeText || 'PayPal', memo: clean([typeText, item].filter(Boolean).join(' · ')), type: typeText,
      account: 'paypal', extId: code ? 'PP-' + code : 'PP-' + hash([date, amount, name, typeText, i].join('|')),
      relatedId: rel ? 'PP-' + rel : undefined, currency: cur, line: i + 1,
      code, rel, typeText, status, cur, raw: r,
    });
  }
  // Pay-later funding rows point to the purchase via the related code.
  const creditFunded = new Set(list.filter((x) => PP_CREDIT.test(x.typeText) && x.amount > 0 && x.rel).map((x) => x.rel));
  // EUR amounts of foreign currency purchases come in conversion rows.
  const conv = new Map<string, number>();
  for (const x of list) if (/umrechnung|conversion/i.test(x.typeText) && x.cur === 'EUR' && x.amount < 0 && x.rel) conv.set(x.rel, x.amount);

  const out: RawRow[] = [];
  for (const x of list) {
    const row: RawRow = { date: x.date, amount: x.amount, payee: x.payee, memo: x.memo, type: x.type, account: 'paypal', extId: x.extId, relatedId: x.relatedId, currency: x.cur, line: x.line };
    if (CANCELLED.test(x.status)) row.skip = 'Отменено или не проведено';
    else if (PP_CREDIT.test(x.typeText) && x.amount > 0) row.skip = 'Финансирование PayPal «Später bezahlen»';
    else if (PP_SERVICE.test(x.typeText)) row.skip = 'Служебное движение PayPal (пополнение / списание с банка)';
    else if (x.cur !== 'EUR') {
      const eur = conv.get(x.code);
      if (eur != null) { row.amount = eur; row.memo += ` · ${(x.amount / 100).toFixed(2)} ${x.cur}`; row.currency = 'EUR'; }
      else row.skip = `Валюта ${x.cur} без пересчёта в EUR`;
    }
    if (!row.skip && PENDING.test(x.status)) row.pending = true;
    if (!row.skip && x.amount < 0 && (creditFunded.has(x.code) || PP_CREDIT.test(x.typeText))) row.payLater = true;
    if (!row.skip && PP_CREDIT.test(x.typeText) && x.amount < 0 && /ruckzahlung|rückzahlung|repayment|tilgung/i.test(x.typeText)) {
      // repayment of PayPal credit from the PayPal balance
      row.payLater = false;
    }
    out.push(row);
  }
  return { kind: 'paypal-csv', rows: out, warnings };
}

// ---------------------------------------------------------------- Sparkasse CSV (CAMT / MT940)
function parseSparkasse(all: string[][], h: number, file: string): ParseResult {
  const head = all[h];
  const warnings: string[] = [];
  const out: RawRow[] = [];
  const counts = new Map<string, number>();
  for (let i = h + 1; i < all.length; i++) {
    const r = all[i];
    const g = getter(head, r);
    const date = parseDate(g('buchungstag', 'buchungsdatum', 'valutadatum'));
    let amount = parseCents(g('betrag', 'umsatz', 'betrageur'));
    if (amount == null && (g('soll') || g('haben'))) amount = g('soll') ? -Math.abs(parseCents(g('soll')) ?? 0) : parseCents(g('haben'));
    if (!date || amount == null || amount === 0) { if (r.join('').trim()) warnings.push(`Строка ${i + 1}: не распознаны дата или сумма`); continue; }
    const text = clean(g('buchungstext'));
    const purpose = clean(g('verwendungszweck'));
    const party = clean(g('beguenstigterzahlungspflichtiger', 'begunstigterzahlungspflichtiger', 'empfanger', 'auftraggeber', 'name'));
    const info = clean(g('info'));
    const cur = (g('waehrung', 'wahrung') || 'EUR').toUpperCase();
    const card = (purpose.match(/Debitk\.\s*(\d+)/i) || [])[1];
    const seed = [g('auftragskonto'), date, amount, party, purpose, text, g('kundenreferenzendtoend', 'mandatsreferenz')].join('|');
    let id = 'S-' + hash(seed);
    const n = counts.get(id) || 0; counts.set(id, n + 1);
    if (n) id += '-' + n;
    const row: RawRow = {
      date, amount, payee: party || text || purpose.slice(0, 60) || 'Sparkasse', memo: clean([text, purpose].filter(Boolean).join(' · ')),
      type: text, account: 'sparkasse', extId: id, card, currency: cur, line: i + 1,
    };
    if (cur !== 'EUR') row.skip = `Валюта ${cur}`;
    if (/vorgemerkt|nicht gebucht/i.test(info)) row.pending = true;
    if (/storno|abgelehnt/i.test(info)) row.skip = 'Сторно';
    out.push(row);
  }
  return { kind: 'sparkasse-csv', rows: out, warnings };
}

// ---------------------------------------------------------------- other banks
function parseGeneric(all: string[][], h: number, file: string): ParseResult {
  const head = all[h];
  const out: RawRow[] = [];
  const warnings: string[] = [];
  for (let i = h + 1; i < all.length; i++) {
    const g = getter(head, all[i]);
    const date = parseDate(g('buchungstag', 'buchungsdatum', 'datum', 'date', 'valutadatum'));
    let amount = parseCents(g('betrag', 'amount', 'umsatz', 'brutto', 'gross'));
    if (amount != null && /^(s|soll|debit)$/i.test(g('sollhaben', 'sh', 'creditdebit')) && amount > 0) amount = -amount;
    if (!date || amount == null) { warnings.push(`Строка ${i + 1}: пропущена`); continue; }
    const payee = clean(g('empfanger', 'auftraggeber', 'name', 'payee', 'beguenstigterzahlungspflichtiger', 'description'));
    const memo = clean(g('verwendungszweck', 'description', 'buchungstext', 'memo'));
    out.push({ date, amount, payee: payee || memo.slice(0, 60), memo, account: 'other', extId: 'G-' + hash([date, amount, payee, memo, i].join('|')), line: i + 1 });
  }
  return { kind: 'generic-csv', rows: out, warnings };
}

// ---------------------------------------------------------------- PDF statements
export interface PdfItem { str: string; x: number; y: number; w: number }
export interface PdfLine { line: string; page: number; y?: number; items?: PdfItem[] }

const AMOUNT_RE = /^[+\-−–]?\s?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}\s?[SH+\-−]?$/;
const PP_CODE_RE = /^[0-9A-Z]{17}$/;

export function parsePdfLines(lines: PdfLine[], file: string): ParseResult {
  const text = lines.map((r) => r.line).join('\n');
  const isPP = /paypal/i.test(text.slice(0, 4000)) && /transaktionscode|transaction id/i.test(text);
  if (isPP && lines.some((l) => l.items)) {
    const r = parsePayPalPdf(lines);
    if (r.rows.length) return r;
  }
  return parseBankPdf(lines, isPP);
}

/** PayPal monthly statement: table "Datum Typ Name E-Mail Transaktionscode Brutto Entgelt Netto". */
function parsePayPalPdf(lines: PdfLine[]): ParseResult {
  const warnings: string[] = [];
  const out: RawRow[] = [];
  const byPage = new Map<number, PdfLine[]>();
  for (const l of lines) { const a = byPage.get(l.page) || []; a.push(l); byPage.set(l.page, a); }
  type Cols = { typ: number; name: number; mail: number; code: number; brutto: number; entgelt: number; netto: number };
  let cols: Cols | null = null;
  for (const [, pl] of [...byPage].sort((a, b) => a[0] - b[0])) {
    const header = pl.find((l) => /^Datum\s+Typ\s+Name/i.test(l.line) && /Netto/i.test(l.line));
    let startY = Infinity;
    if (header?.items) {
      const x = (re: RegExp) => header.items!.find((i) => re.test(i.str))?.x ?? NaN;
      cols = { typ: x(/^Typ/), name: x(/^Name/), mail: x(/^E-?Mail/i), code: x(/^Transaktions/i), brutto: x(/^Brutto/), entgelt: x(/^Entgelt|^Gebühr/i), netto: x(/^Netto/) };
      startY = header.y!;
    }
    if (!cols) continue;
    const C = cols;
    // anchors: a line with a date in the first column and a 17-char transaction code
    const anchors = pl.filter((l) => (l.y ?? 0) < startY && l.items && /^\d{2}\.\d{2}\.\d{2,4}$/.test(l.items[0].str) && l.items.some((i) => PP_CODE_RE.test(i.str)));
    if (!anchors.length) continue;
    const bucket = new Map<PdfLine, PdfItem[]>(anchors.map((a) => [a, []]));
    const footer = pl.find((l) => (l.y ?? 0) < (anchors[anchors.length - 1].y ?? 0) && /^(Hinweis|Copyright|Seite \d)/.test(l.line));
    for (const l of pl) {
      if ((l.y ?? 0) >= startY || !l.items) continue;
      if (footer && (l.y ?? 0) <= (footer.y ?? 0)) continue;
      let best: PdfLine | null = null, bd = 99;
      for (const a of anchors) { const d = Math.abs((a.y ?? 0) - (l.y ?? 0)); if (d < bd) { bd = d; best = a; } }
      if (!best || bd > 16) continue;
      bucket.get(best)!.push(...l.items);
    }
    const colOf = (x: number) => {
      if (x >= C.netto - 25) return 'netto';
      if (x >= C.entgelt - 25) return 'entgelt';
      if (x >= C.brutto - 25) return 'brutto';
      if (x >= C.code - 6) return 'code';
      if (x >= C.mail - 6) return 'mail';
      if (x >= C.name - 6) return 'name';
      if (x >= C.typ - 6) return 'typ';
      return 'date';
    };
    for (const a of anchors) {
      const items = bucket.get(a)!.sort((p, q) => q.y - p.y || p.x - q.x);
      const parts: Record<string, string[]> = {};
      for (const it of items) (parts[colOf(it.x)] ||= []).push(it.str);
      const date = parseDate(a.items![0].str);
      const code = (parts.code || []).find((s) => PP_CODE_RE.test(s)) || a.items!.find((i) => PP_CODE_RE.test(i.str))!.str;
      const nums = a.items!.filter((i) => AMOUNT_RE.test(i.str)).map((i) => parseCents(i.str));
      const net = parseCents((parts.netto || []).join('')) ?? nums[nums.length - 1] ?? null;
      const gross = parseCents((parts.brutto || []).join('')) ?? nums[0] ?? null;
      const amount = gross ?? net;
      if (!date || amount == null) { warnings.push(`Стр. ${a.page}: ${a.line.slice(0, 90)}`); continue; }
      const typ = clean((parts.typ || []).join(' ').replace(/- /g, '-'));
      const name = clean((parts.name || []).reduce((a, s) => (a && /^\p{Ll}/u.test(s) && !/\s$/.test(a) ? a + s : a ? a + ' ' + s : s), '').replace(/(\S)- (\S)/g, '$1$2'));
      const mail = clean((parts.mail || []).join(''));
      const row: RawRow = { date, amount, payee: name || mail || typ || 'PayPal', memo: clean([typ, mail].filter(Boolean).join(' · ')), type: typ, account: 'paypal', extId: 'PP-' + code, line: a.page };
      if (PP_SERVICE.test(typ) || /bankgutschrift|eingeleitete|abbuchung vom paypal|gutschrift\)|transfer/i.test(typ)) row.skip = 'Служебное движение PayPal (пополнение / списание с банка)';
      if (PP_CREDIT.test(typ) && amount > 0) row.skip = 'Финансирование «Später bezahlen»';
      if (PP_CREDIT.test(typ) && amount < 0) row.payLater = true;
      out.push(row);
    }
  }
  // purchases funded by pay-later have an adjacent credit row with the same amount
  return { kind: 'paypal-pdf', rows: out, warnings };
}

/** Bank statements (Sparkasse Kontoauszug and similar). Uses Soll/Haben columns when present. */
function parseBankPdf(lines: PdfLine[], isPP: boolean): ParseResult {
  const text = lines.map((r) => r.line).join('\n');
  const isSK = /sparkasse|kontoauszug|buchungstag|kontostand am|wertstellung/i.test(text) && !isPP;
  const account = isPP ? 'paypal' : isSK ? 'sparkasse' : 'other';
  const yr = Number((text.match(/(?:Kontoauszug|Abrechnung|Zeitraum|Auszug)[^\n]{0,60}?(20\d{2})/i) || text.match(/\b(20\d{2})\b/) || [])[1]) || new Date().getFullYear();
  const out: RawRow[] = [];
  const warnings: string[] = [];
  const counts = new Map<string, number>();
  const dateRe = /^(\d{1,2}[./]\d{1,2}[./](?:20\d\d|\d\d)|\d{1,2}\.\d{1,2}\.|\d{4}-\d{2}-\d{2})(?=\s|$)/;
  // Soll/Haben column positions (per page)
  const sollX = new Map<number, number>(), habenX = new Map<number, number>();
  for (const l of lines) {
    if (!l.items) continue;
    const s = l.items.find((i) => /^(Soll|Belastung|Lastschrift|Ausgang)/i.test(i.str));
    const h = l.items.find((i) => /^(Haben|Gutschrift|Eingang)/i.test(i.str));
    if (s && h && /betrag|eur|soll|haben/i.test(l.line)) { sollX.set(l.page, s.x + s.w / 2); habenX.set(l.page, h.x + h.w / 2); }
  }
  let last: RawRow | null = null;
  for (const l of lines) {
    const { line, page } = l;
    const dm = line.match(dateRe);
    if (!dm) {
      if (last && last.line === page && !/^(seite|summe|kontostand|endsaldo|saldo|sparkasse|datum|iban|bic|übertrag|ubertrag|neuer|alter|blatt|auszug)/i.test(line) && last.memo.length < 400) {
        last.memo = clean(last.memo + ' ' + line);
        if (/^(kartenzahlung|lastschrift|uberweisung|überweisung|gutschrift|dauerauftrag|zahlung|allgemeine|basislastschrift|echtzeit|einzug|entgelt|lohn|gehalt)/i.test(last.payee) && !/^\d/.test(line) && !/debitk/i.test(line)) {
          last.payee = clean(line.split('//')[0]).slice(0, 80);
        }
        const card = (line.match(/Debitk\.\s*(\d+)/i) || [])[1];
        if (card) last.card = card;
      }
      continue;
    }
    last = null;
    if (/kontostand|saldo|anfangsbestand|endbestand|^.{0,12}übertrag|gesamtbetrag|abschlussbetrag|total balance|anfangssaldo|endsaldo/i.test(line)) continue;
    const date = parseDate(dm[1], false, yr);
    let amtItem: PdfItem | undefined;
    if (l.items) amtItem = [...l.items].reverse().find((i) => AMOUNT_RE.test(i.str));
    let amountStr = amtItem?.str;
    if (!amountStr) {
      const m = [...line.matchAll(/(?:^|\s)([+\-−–]?\s?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}\s?[SH+\-]?)(?=\s|$|€|EUR)/g)];
      amountStr = m[m.length - 1]?.[1];
    }
    if (!date || !amountStr) { warnings.push(`Стр. ${page}: ${line.slice(0, 90)}`); continue; }
    let amount = parseCents(amountStr.replace(/\s/g, ''));
    if (amount == null || amount === 0) { warnings.push(`Стр. ${page}: ${line.slice(0, 90)}`); continue; }
    const explicit = /[-−–S]\s*$|^[-−–]/.test(amountStr.trim()) || /[+H]\s*$|^\+/.test(amountStr.trim());
    if (!explicit && amtItem && sollX.has(page) && habenX.has(page)) {
      const cx = amtItem.x + amtItem.w / 2;
      amount = Math.abs(cx - sollX.get(page)!) < Math.abs(cx - habenX.get(page)!) ? -Math.abs(amount) : Math.abs(amount);
    } else if (!explicit && account !== 'paypal') {
      amount = /gutschrift|lohn|gehalt|eingang|einzahlung|zins|erstattung|kindergeld|rente/i.test(line) ? Math.abs(amount) : -Math.abs(amount);
    }
    let rest = line.slice(dm[0].length).trim();
    const second = rest.match(dateRe);
    if (second) rest = rest.slice(second[0].length).trim();
    const name = clean(rest.replace(amountStr, '').replace(/\bEUR\b/g, '')) || 'Без названия';
    let id = 'PDF-' + hash([account, date, amount, name].join('|'));
    const n = counts.get(id) || 0; counts.set(id, n + 1);
    id += '-' + n;
    const row: RawRow = { date, amount, payee: name.slice(0, 120), memo: name, type: name.split(' ')[0], account, extId: id, line: page };
    if (/\b(?:USD|CHF|GBP|CAD|PLN|UAH|JPY|CZK)\b|[$£]/.test(line)) row.skip = 'Проверьте валюту вручную';
    if (/vorgemerkt/i.test(line)) row.pending = true;
    const card = (line.match(/Debitk\.\s*(\d+)/i) || [])[1];
    if (card) row.card = card;
    out.push(row);
    last = row;
  }
  return { kind: isPP ? 'paypal-pdf' : isSK ? 'sparkasse-pdf' : 'unknown', rows: out, warnings };
}
