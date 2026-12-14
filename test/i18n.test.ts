// Interface languages: every Russian string the code passes to t() has a German
// and an English translation, placeholders match, and formatting follows the language.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import de from '../src/shared/locales/de';
import en from '../src/shared/locales/en';
import { langFromLocale, setLang, t, tp } from '../src/shared/i18n';
import { dateRu, money, monthLabel, weekday } from '../src/shared/util';
import { relabelDefaults, emptyDb } from '../src/shared/defaults';

const CYR = /[А-Яа-яЁё]/;
const LIT = String.raw`'((?:[^'\\\n]|\\.)*)'`;
const CALL = new RegExp(String.raw`(?<![\w.$])(?:t|tr|L)\(\s*` + LIT, 'g');
const TP = new RegExp(String.raw`(?<![\w.])(?:tp|plural)\(\s*[^,]+,\s*` + LIT + String.raw`\s*,\s*` + LIT + String.raw`\s*,\s*` + LIT, 'g');
// files whose module-level labels are translated where they are shown
const MODULE_FILES = ['src/shared/defaults.ts', 'src/renderer/App.tsx', 'src/renderer/components/Overlays.tsx', 'src/renderer/pages/Import.tsx', 'src/renderer/pages/Obligations.tsx', 'src/renderer/pages/Subscriptions.tsx'];
const unescape = (s: string) => s.replace(/\\n/g, '\n').replace(/\\'/g, "'").replace(/\\\\/g, '\\');

function sourceKeys(): Map<string, string> {
  const root = path.join(__dirname, '..');
  const keys = new Map<string, string>();
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'locales') walk(p); continue; }
      if (!/\.tsx?$/.test(e.name) || e.name === 'i18n.ts' || e.name === 'migrate.ts') continue;
      const rel = path.relative(root, p).replace(/\\/g, '/');
      const s = fs.readFileSync(p, 'utf8');
      for (const m of s.matchAll(CALL)) { const k = unescape(m[1]); if (CYR.test(k)) keys.set(k, rel); }
      for (const m of s.matchAll(TP)) for (const g of [1, 3]) { const k = unescape(m[g]); if (CYR.test(k)) keys.set(k, rel); }
      if (MODULE_FILES.includes(rel)) {
        for (const m of s.matchAll(new RegExp(LIT, 'g'))) {
          const k = unescape(m[1]);
          if (CYR.test(k) && !/[\\^$|[\]]/.test(m[1])) keys.set(k, rel);
        }
      }
    }
  };
  walk(path.join(root, 'src'));
  return keys;
}

const placeholders = (s: string) => (s.match(/\{\w+\}/g) || []).sort().join(',');

afterEach(() => setLang('ru'));

describe('interface languages', () => {
  it('has a German and an English text for every string in the code', () => {
    const keys = sourceKeys();
    expect(keys.size).toBeGreaterThan(800);
    const missing = [...keys].filter(([k]) => !(k in de) || !(k in en)).map(([k, f]) => `${f}: ${k}`);
    expect(missing).toEqual([]);
  });

  it('keeps the placeholders of every text', () => {
    const bad = [de, en].flatMap((d) => Object.entries(d).filter(([k, v]) => placeholders(k) !== placeholders(v)).map(([k, v]) => `${k} → ${v}`));
    expect(bad).toEqual([]);
  });

  it('translates, fills placeholders and falls back to Russian', () => {
    expect(t('Сохранить')).toBe('Сохранить');
    setLang('de');
    expect(t('Сохранить')).toBe('Speichern');
    expect(t('Версия {version} готова к установке', { version: '4.2.0' })).toBe('Version 4.2.0 ist bereit zur Installation');
    expect(t('Строка, которой нет в словаре')).toBe('Строка, которой нет в словаре');
    setLang('en');
    expect(t('Сохранить')).toBe('Save');
    expect(tp(1, 'операция', 'операции', 'операций')).toBe('transaction');
    expect(tp(5, 'операция', 'операции', 'операций')).toBe('transactions');
    setLang('ru');
    expect(tp(3, 'операция', 'операции', 'операций')).toBe('операции');
  });

  it('formats months, dates and money in the interface language', () => {
    setLang('de');
    expect(monthLabel('2026-03')).toBe('März 2026');
    expect(dateRu('2026-03-05')).toBe('5. März');
    expect(weekday('2026-03-08')).toBe('So');
    expect(money(123456)).toBe('1.234,56 €');
    setLang('en');
    expect(monthLabel('2026-03')).toBe('March 2026');
    expect(money(123456)).toBe('1,234.56 €');
    setLang('ru');
    expect(monthLabel('2026-03')).toBe('Март 2026');
    expect(dateRu('2026-03-05')).toBe('5 марта');
  });

  it('picks the language of a new installation from Windows', () => {
    expect(langFromLocale('de-DE')).toBe('de');
    expect(langFromLocale('ru')).toBe('ru');
    expect(langFromLocale('uk-UA')).toBe('ru');
    expect(langFromLocale('en-US')).toBe('en');
    expect(langFromLocale('fr-FR')).toBe('en');
  });

  it('renames built-in categories on a language switch but keeps the user’s names', () => {
    setLang('ru');
    const db = emptyDb('');
    db.categories.find((c) => c.id === 'health')!.name = 'Моё здоровье';
    relabelDefaults(db, 'ru', 'de');
    expect(db.categories.find((c) => c.id === 'food')!.name).toBe('Lebensmittel');
    expect(db.categories.find((c) => c.id === 'health')!.name).toBe('Моё здоровье');
    expect(db.accounts.find((a) => a.id === 'cash')!.name).toBe('Bargeld');
    relabelDefaults(db, 'de', 'en');
    expect(db.categories.find((c) => c.id === 'food')!.name).toBe('Groceries');
    setLang('de');
    expect(emptyDb('').categories.find((c) => c.id === 'food')!.name).toBe('Lebensmittel');
  });
});
