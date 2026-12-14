// Bank bookings from structured sources (CAMT XML, MT940, FinTS) → statement rows.
import type { RawRow } from '../../shared/types';
import { clean, hash } from '../../shared/util';
import { cardOf } from './statements';
import { bankOfBlz } from './bankdir';
import { t as tr } from '../../shared/i18n';

/** One booking as the bank describes it, independent of the format. */
export interface BankTx {
  date: string; // booking date, ISO
  valueDate?: string;
  amount: number; // cents, negative = outgoing
  currency?: string;
  remoteName?: string;
  remoteIban?: string;
  purpose?: string;
  bookingText?: string;
  e2e?: string;
  mandate?: string;
  bankRef?: string;
  pending?: boolean;
  reversal?: boolean;
}

/** GeldFlow account id for a bank account (by IBAN / BLZ): sparkasse, volksbank, dkb … */
export function accountIdOf(iban?: string, blz?: string): string {
  const code = blz || (iban && /^DE\d{20}$/.test(iban.replace(/\s/g, '')) ? iban.replace(/\s/g, '').slice(4, 12) : '');
  const name = (code && bankOfBlz(code)?.name) || '';
  if (/sparkasse|landesbank|\bbw-bank\b|s-bank/i.test(name)) return 'sparkasse';
  if (/volksbank|raiffeisen|vr[ -]?bank|spar(da|-)|psd/i.test(name)) return 'volksbank';
  if (/dkb|deutsche kreditbank/i.test(name)) return 'dkb';
  if (/ing-?diba|\bing\b/i.test(name)) return 'ing';
  if (/comdirect/i.test(name)) return 'comdirect';
  if (/commerzbank/i.test(name)) return 'commerzbank';
  if (/postbank/i.test(name)) return 'postbank';
  if (/deutsche bank/i.test(name)) return 'deutschebank';
  if (/n26/i.test(name)) return 'n26';
  return 'other';
}

export const isoOfDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Rows for the importer; ids are stable so the same booking from a file and from FinTS matches. */
export function bankTxRows(list: BankTx[], account: string, ownIban = ''): RawRow[] {
  const counts = new Map<string, number>();
  const out: RawRow[] = [];
  for (const t of list) {
    if (!t.date || !t.amount) continue;
    const purpose = clean(t.purpose);
    const text = clean(t.bookingText);
    const party = clean(t.remoteName);
    const seed = [ownIban, t.date, t.amount, t.e2e && t.e2e !== 'NOTPROVIDED' ? t.e2e : '', t.mandate || '', party, purpose].join('|');
    let id = 'X-' + hash(seed);
    const n = counts.get(id) || 0; counts.set(id, n + 1);
    if (n) id += '-' + n;
    const cur = (t.currency || 'EUR').toUpperCase();
    const row: RawRow = {
      date: t.date, amount: t.amount, payee: (party || text || purpose.slice(0, 60) || tr('Банк')).slice(0, 120),
      memo: clean([text, purpose].filter(Boolean).join(' · ')), type: text, account, extId: id,
      card: cardOf(purpose), currency: cur,
    };
    if (cur !== 'EUR') row.skip = tr('Валюта {cur}', { cur });
    if (t.pending) row.pending = true;
    out.push(row);
  }
  return out;
}

/** lib-fints / MT940 transaction → BankTx. */
export function fromLibTx(t: {
  entryDate?: Date; valueDate?: Date; amount: number; bookingText?: string; purpose?: string; remoteName?: string;
  remoteAccountNumber?: string; e2eReference?: string; mandateReference?: string; bankReference?: string; transactionType?: string; fundsCode?: string;
}, currency = 'EUR', pending = false): BankTx {
  const d = t.entryDate && !isNaN(+t.entryDate) ? t.entryDate : t.valueDate!;
  return {
    date: isoOfDate(d), valueDate: t.valueDate ? isoOfDate(t.valueDate) : undefined,
    amount: Math.round(t.amount * 100), currency, remoteName: t.remoteName, remoteIban: t.remoteAccountNumber,
    purpose: t.purpose, bookingText: t.bookingText, e2e: t.e2eReference, mandate: t.mandateReference,
    bankRef: t.bankReference, pending, reversal: /^R/.test(t.fundsCode || ''),
  };
}
