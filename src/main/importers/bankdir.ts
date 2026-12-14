// German bank directory: BLZ → name and FinTS PIN/TAN address (CC0 data, fints-institute-db).
import data from '../fints/banks.json';

export interface BankDirEntry { blz: string; name: string; url: string }

// Fiducia / GAD moved to Atruvia; the old hosts redirect, which FinTS clients must not follow.
const MOVED: [RegExp, string][] = [
  [/^https:\/\/(hbci\d*\.fiducia\.de|hbci-pintan\.gad\.de|fints\d*\.fiducia\.de)\//i, 'https://fints1.atruvia.de/cgi-bin/hbciservlet'],
];

let index: Map<string, BankDirEntry> | null = null;
function load() {
  if (index) return index;
  const d = data as unknown as { urls: string[]; rows: [string, string, number][] };
  index = new Map(d.rows.map(([blz, name, u]) => {
    let url = u >= 0 ? d.urls[u] : "";
    for (const [re, to] of MOVED) if (re.test(url)) url = to;
    if (!url && /^commerzbank\b/i.test(name)) url = 'https://fints.commerzbank.de/fints';
    return [blz, { blz, name, url }];
  }));
  return index;
}

export function bankOfBlz(blz: string): BankDirEntry | undefined {
  return load().get(String(blz).replace(/\s/g, ''));
}

/** "DE89 3704 0044 0532 0130 00" → BLZ 37040044 (German IBANs only). */
export function blzOfIban(iban: string): string | undefined {
  const s = String(iban).replace(/\s/g, '').toUpperCase();
  return /^DE\d{20}$/.test(s) ? s.slice(4, 12) : undefined;
}

/** IBAN checksum (ISO 13616 mod 97). */
export function validIban(iban: string): boolean {
  const s = String(iban).replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const r = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let m = 0;
  for (const ch of r) m = (m * 10 + +ch) % 97;
  return m === 1;
}

export function searchBanks(q: string, limit = 12): BankDirEntry[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const all = [...load().values()];
  if (/^\d{3,8}$/.test(s)) return all.filter((b) => b.blz.startsWith(s)).slice(0, limit);
  return all.filter((b) => b.name.toLowerCase().includes(s)).slice(0, limit);
}
