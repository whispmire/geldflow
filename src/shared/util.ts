import type { Cents, ISODate, MonthKey } from './types';
import { t as tr, tp, getLang, locale } from './i18n';

// ---------- ids & hashing ----------
export function uid(prefix = ''): string {
  const g = (globalThis as any).crypto;
  const rnd = g?.randomUUID ? g.randomUUID().replace(/-/g, '').slice(0, 16) : Math.random().toString(36).slice(2, 18);
  return prefix + rnd;
}

/** Fast deterministic 64-bit-ish string hash (FNV-1a + secondary). */
export function hash(s: string): string {
  let h = 2166136261, g = 48611;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h = Math.imul(h ^ c, 16777619);
    g = Math.imul(g ^ c, 65599);
  }
  return (h >>> 0).toString(36) + (g >>> 0).toString(36);
}

export const nowIso = () => new Date().toISOString();

// ---------- money ----------
const nfCache: Record<string, [Intl.NumberFormat, Intl.NumberFormat]> = {};
const fmts = () => (nfCache[locale()] ??= [new Intl.NumberFormat(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }), new Intl.NumberFormat(locale(), { maximumFractionDigits: 0 })]);
const nf = { format: (n: number) => fmts()[0].format(n) };
const nf0 = { format: (n: number) => fmts()[1].format(n) };

export function money(c: Cents, opts: { sign?: boolean; cur?: boolean; round?: boolean } = {}): string {
  const { sign = false, cur = true, round = false } = opts;
  const abs = Math.abs(c) / 100;
  const s = round ? nf0.format(Math.round(abs)) : nf.format(abs);
  const pre = c < 0 ? '−' : sign && c > 0 ? '+' : '';
  return pre + s + (cur ? ' €' : '');
}

/** Compact money: 1,2 тыс. € */
export function moneyShort(c: Cents): string {
  const a = Math.abs(c) / 100;
  const pre = c < 0 ? '−' : '';
  if (a >= 10000) return pre + nf0.format(Math.round(a / 1000)) + tr(' тыс. €');
  if (a >= 1000) return pre + (a / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 }) + tr(' тыс. €');
  return pre + nf0.format(Math.round(a)) + ' €';
}

/** Parse German/Russian/English formatted amount into cents. Returns null if not a number. */
export function parseCents(input: unknown): Cents | null {
  if (typeof input === 'number') return Number.isFinite(input) ? Math.round(input * 100) : null;
  let t = String(input ?? '').trim().replace(/\s| |€|EUR|'/gi, '').replace(/[−–]/g, '-');
  if (!t) return null;
  let minus = /^-|-$|^\(.*\)$/.test(t);
  if (/[Ss]$/.test(t)) minus = true; // Soll
  t = t.replace(/^[+(-]+|[+\-SHsh)]+$/g, '');
  if (!/^(?:\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]\d{1,2})?$/.test(t)) return null;
  const m = t.match(/[.,](\d{1,2})$/);
  const whole = Number((m ? t.slice(0, -m[0].length) : t).replace(/[.,]/g, ''));
  const frac = m ? Number(m[1].padEnd(2, '0')) : 0;
  const n = whole * 100 + frac;
  if (!Number.isSafeInteger(n)) return null;
  return minus ? -n : n;
}

/** Evaluate a simple Excel arithmetic formula like "=17.27+6.45-3" to cents. */
export function evalSimpleFormula(f: string): Cents | null {
  const s = f.replace(/^=/, '').replace(/\s+/g, '');
  if (!/^[-+]?\d+(?:\.\d+)?(?:[-+]\d+(?:\.\d+)?)*$/.test(s)) return null;
  let total = 0;
  for (const m of s.matchAll(/([-+]?)(\d+(?:\.\d+)?)/g)) {
    const v = Math.round(parseFloat(m[2]) * 100);
    total += m[1] === '-' ? -v : v;
  }
  return total;
}

// ---------- dates ----------
export const pad = (n: number) => String(n).padStart(2, '0');

export function todayISO(): ISODate {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const monthOf = (d: ISODate): MonthKey => d.slice(0, 7);

export function addMonths(m: MonthKey, n: number): MonthKey {
  let y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1 + n;
  y += Math.floor(mo / 12);
  mo = ((mo % 12) + 12) % 12;
  return `${y}-${pad(mo + 1)}`;
}

export function daysInMonth(m: MonthKey): number {
  const y = +m.slice(0, 4), mo = +m.slice(5, 7);
  return new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

export function dayNum(d: ISODate): number {
  return Math.round(Date.parse(d + 'T00:00:00Z') / 86400000);
}
export function fromDayNum(n: number): ISODate {
  return new Date(n * 86400000).toISOString().slice(0, 10);
}
export const addDays = (d: ISODate, n: number) => fromDayNum(dayNum(d) + n);
export const diffDays = (a: ISODate, b: ISODate) => dayNum(b) - dayNum(a);

export function isValidISO(d: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const n = dayNum(d);
  return Number.isFinite(n) && fromDayNum(n) === d;
}

/** Parse dd.mm.yyyy, dd.mm.yy, yyyy-mm-dd, mm/dd/yyyy (us=true) */
export function parseDate(s: string, us = false, fallbackYear?: number): ISODate | '' {
  const t = String(s ?? '').trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  let y: string, mo: string, d: string;
  if (m) [, y, mo, d] = m;
  else {
    m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\b/);
    if (m) {
      if (us) [, mo, d, y] = m; else [, d, mo, y] = m;
    } else {
      m = t.match(/^(\d{1,2})\.(\d{1,2})\.?$/);
      if (!m || !fallbackYear) return '';
      [, d, mo] = m; y = String(fallbackYear);
    }
  }
  if (y.length === 2) y = '20' + y;
  const iso = `${y}-${pad(+mo)}-${pad(+d)}`;
  return isValidISO(iso) && +y >= 1990 && +y < 2100 ? iso : '';
}

const MONTHS_RU = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
export const MONTHS_DE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = {
  ru: ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'],
  de: ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};
const WD = { ru: ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'], de: ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'], en: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] };

/** Month names in the interface language (January = index 0). */
export const monthNames = () => ({ ru: MONTHS_RU, de: MONTHS_DE, en: MONTHS_EN })[getLang()];
export const monthShortNames = () => SHORT[getLang()];

export const monthLabel = (m: MonthKey) => `${monthNames()[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
export const monthShort = (m: MonthKey) => `${monthShortNames()[+m.slice(5, 7) - 1]} ${m.slice(2, 4)}`;
/** "5 марта" / "5. März" / "5 March" */
export const dateRu = (d: ISODate) => (d ? new Date(d + 'T12:00:00Z').toLocaleDateString(locale(), { day: 'numeric', month: 'long', timeZone: 'UTC' }) : '');
export const dateDe = (d: ISODate) => (d ? d.split('-').reverse().join('.') : '');
export const weekday = (d: ISODate) => WD[getLang()][new Date(d + 'T12:00:00Z').getUTCDay()];
export const isWeekend = (d: ISODate) => { const w = new Date(d + 'T12:00:00Z').getUTCDay(); return w === 0 || w === 6; };

export function monthRange(from: MonthKey, to: MonthKey): MonthKey[] {
  const out: MonthKey[] = [];
  for (let m = from; m <= to && out.length < 600; m = addMonths(m, 1)) out.push(m);
  return out;
}

// ---------- text ----------
export const clean = (s: unknown) => String(s ?? '').replace(/[\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim();

/** lowercase, strip accents, ß→ss, collapse to words separated by single spaces */
export function words(s: unknown): string {
  return clean(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9а-яё]+/g, ' ').trim();
}
/** same as words but without spaces (for fuzzy contains) */
export const squash = (s: unknown) => words(s).replace(/ /g, '');

export function sum<T>(a: T[], fn: (x: T) => number): number {
  let s = 0;
  for (const x of a) s += fn(x);
  return s;
}

export function groupBy<T, K>(a: T[], fn: (x: T) => K): Map<K, T[]> {
  const m = new Map<K, T[]>();
  for (const x of a) {
    const k = fn(x);
    const arr = m.get(k);
    if (arr) arr.push(x); else m.set(k, [x]);
  }
  return m;
}

export function median(a: number[]): number {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

export function plural(n: number, one: string, few: string, many: string): string {
  return tp(n, one, few, many);
}

export function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Pretty payee name from statement noise. */
export function prettyPayee(raw: string): string {
  let s = clean(raw)
    .replace(/^(Kartenzahlung bei|Zahlung an|Zahlung bei|Gutschrift von|Überweisung an|Lastschrift von|Einkauf bei|Onlinekauf bei)\s+/i, '')
    .replace(/\s*\/\/.*$/, '')
    .replace(/\s+(GmbH(?: & Co\. KG)?|AG|SE|KG|e\.K\.|S\.?a\.?r\.?l\.?|S\.à r\.l\.|B\.V\.|Ltd\.?|Inc\.?|a\/s|BV)(\b.*)?$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (s === s.toUpperCase() && s.length > 3) s = s.toLowerCase().replace(/(^|\s|-)(\p{L})/gu, (_m, a, b) => a + b.toUpperCase());
  return s.slice(0, 80) || clean(raw).slice(0, 80);
}
