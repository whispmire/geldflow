// Interface languages. The Russian text is the key; German and English
// dictionaries translate it. A missing entry falls back to Russian.
import de from './locales/de';
import en from './locales/en';

export type Lang = 'ru' | 'de' | 'en';
export const LANGS: [Lang, string][] = [['ru', 'Русский'], ['de', 'Deutsch'], ['en', 'English']];

const dicts: Record<Exclude<Lang, 'ru'>, Record<string, string>> = { de, en };
let lang: Lang = 'ru';

export function setLang(l: string | undefined) { lang = l === 'de' || l === 'en' ? l : 'ru'; }
export const getLang = (): Lang => lang;

/** Language for a new installation from the system locale ("de-DE" → de). */
export function langFromLocale(locale: string | undefined): Lang {
  const s = String(locale || '').toLowerCase();
  if (s.startsWith('ru') || s.startsWith('uk') || s.startsWith('be') || s.startsWith('kk')) return 'ru';
  if (s.startsWith('de')) return 'de';
  return s ? 'en' : 'ru';
}

/** t('Добавлено {n}', { n: 3 }) */
export function t(s: string, vars?: Record<string, unknown>): string {
  let out = lang === 'ru' ? s : dicts[lang][s] ?? s;
  if (vars) out = out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return out;
}

/** Same as t, for a language other than the current one. */
export function tIn(l: Lang, s: string, vars?: Record<string, unknown>): string {
  const prev = lang;
  lang = l;
  try { return t(s, vars); } finally { lang = prev; }
}

export const locale = () => ({ ru: 'ru-RU', de: 'de-DE', en: 'en-GB' })[lang];

/** Russian plural forms; German and English use one/many from the dictionaries. */
export function tp(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(n) % 100, b = a % 10;
  if (lang !== 'ru') return t(a === 1 ? one : many);
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
