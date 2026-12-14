import type { Account, Category, Db, Person, Rule, Settings } from './types';
import { HALF, SHARED, UNKNOWN } from './types';
import { t, tIn, type Lang } from './i18n';

export const APP_NAME = 'GeldFlow';

/** People are created by the first-run wizard (or taken from a GeldFlow 3 workbook). */
export const DEFAULT_PEOPLE: Person[] = [];

/** Colours offered for new people. */
export const PERSON_COLORS = ['#7c5cff', '#ec5f9a', '#18a87c', '#e08a2c', '#0ea5c6', '#e5484d'];

export const OWNER_SPECIAL: Record<string, { name: string; short: string; color: string }> = {
  [SHARED]: { get name() { return t('Общие'); }, get short() { return t('О'); }, color: '#2fb3a3' },
  [HALF]: { get name() { return t('Пополам'); }, short: '½', color: '#f0a43a' },
  [UNKNOWN]: { get name() { return t('Не определён'); }, short: '?', color: '#98a2b8' },
};

export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'income', get name() { return t('Доходы'); }, get short() { return t('Доходы'); }, icon: 'arrow-down-left', color: '#18a87c', kind: 'income', order: 0, legacy: 'F' },
  { id: 'fixed', get name() { return t('Регулярные платежи'); }, get short() { return t('Регулярные'); }, icon: 'calendar-clock', color: '#7c5cff', kind: 'fixed', order: 1, legacy: 'E' },
  { id: 'food', get name() { return t('Продукты'); }, get short() { return t('Продукты'); }, icon: 'basket', color: '#22a06b', kind: 'expense', order: 2, legacy: 'H' },
  { id: 'care', get name() { return t('Уход за собой'); }, get short() { return t('Уход'); }, icon: 'sparkles', color: '#e05ea7', kind: 'expense', order: 3, optional: true, legacy: 'I' },
  { id: 'home', get name() { return t('Для дома'); }, get short() { return t('Для дома'); }, icon: 'home', color: '#e08a2c', kind: 'expense', order: 4, legacy: 'J' },
  { id: 'personal', get name() { return t('Личные расходы'); }, get short() { return t('Личное'); }, icon: 'bag', color: '#5b7cfa', kind: 'expense', order: 5, optional: true, legacy: 'K' },
  { id: 'health', get name() { return t('Здоровье'); }, get short() { return t('Здоровье'); }, icon: 'heart', color: '#e5484d', kind: 'expense', order: 6, legacy: 'L' },
  { id: 'clothes', get name() { return t('Одежда и аксессуары'); }, get short() { return t('Одежда'); }, icon: 'shirt', color: '#a35bdc', kind: 'expense', order: 7, optional: true, legacy: 'M' },
  { id: 'events', get name() { return t('События и поездки'); }, get short() { return t('События'); }, icon: 'ticket', color: '#0ea5c6', kind: 'expense', order: 8, optional: true, legacy: 'N' },
  { id: 'debts', get name() { return t('Долги и залоги'); }, get short() { return t('Долги'); }, icon: 'landmark', color: '#8a6d3b', kind: 'expense', order: 9, legacy: 'O' },
  { id: 'education', get name() { return t('Образование'); }, get short() { return t('Учёба'); }, icon: 'graduation', color: '#3b82f6', kind: 'expense', order: 10, legacy: 'P' },
  { id: 'savings', get name() { return t('Накопления'); }, get short() { return t('Копилка'); }, icon: 'piggy', color: '#14b8a6', kind: 'savings', order: 11, legacy: 'C' },
];

export const DEFAULT_ACCOUNTS: Account[] = [
  { id: 'cash', get name() { return t('Наличные'); }, kind: 'cash', color: '#6b7a90', onBudget: true },
];

/** Banks offered in the first-run wizard. `id` is also the account id the importer uses. */
export interface BankInfo { id: string; name: string; color: string; kind: Account['kind']; url?: string; export: string }
export const BANKS: BankInfo[] = [
  { id: 'sparkasse', name: 'Sparkasse', color: '#e5202e', kind: 'bank', url: 'https://www.sparkasse.de/', get export() { return t('Онлайн-банкинг → Umsätze → Export «CSV-CAMT», или PDF-выписки из Postfach'); } },
  { id: 'paypal', name: 'PayPal', color: '#1d6fe0', kind: 'paypal', url: 'https://www.paypal.com/reports/dlog', get export() { return t('Berichte → Aktivitäten herunterladen → CSV «Alle Transaktionen», или ежемесячные PDF-выписки'); } },
  { id: 'volksbank', name: 'Volksbank / Raiffeisenbank', color: '#0066b3', kind: 'bank', url: 'https://www.vr.de/', export: 'Umsätze → Exportieren → CSV' },
  { id: 'dkb', name: 'DKB', color: '#148dea', kind: 'bank', url: 'https://banking.dkb.de/', export: 'Umsätze → Download → CSV' },
  { id: 'ing', name: 'ING', color: '#ff6200', kind: 'bank', url: 'https://banking.ing.de/', export: 'Umsatzanzeige → Export → CSV' },
  { id: 'commerzbank', name: 'Commerzbank', color: '#ffcc00', kind: 'bank', url: 'https://www.commerzbank.de/', export: 'Umsätze → Export → CSV' },
  { id: 'deutschebank', name: 'Deutsche Bank', color: '#0018a8', kind: 'bank', url: 'https://meine.deutsche-bank.de/', export: 'Umsätze → Export → CSV' },
  { id: 'postbank', name: 'Postbank', color: '#ffcc00', kind: 'bank', url: 'https://banking.postbank.de/', export: 'Umsätze → Export → CSV' },
  { id: 'comdirect', name: 'comdirect', color: '#fff500', kind: 'bank', url: 'https://www.comdirect.de/', export: 'Umsätze → Export → CSV' },
  { id: 'n26', name: 'N26', color: '#36a18b', kind: 'bank', url: 'https://app.n26.com/', export: 'Downloads → Kontoauszüge / CSV' },
  { id: 'revolut', name: 'Revolut', color: '#191c1f', kind: 'bank', url: 'https://app.revolut.com/', get export() { return t('Счёт → Выписка → Excel/CSV'); } },
  { id: 'other', get name() { return t('Другой банк'); }, color: '#6b7a90', kind: 'other', get export() { return t('Экспорт операций в CSV из онлайн-банкинга'); } },
];

export function bankInfo(id: string): BankInfo | undefined {
  return BANKS.find((b) => b.id === id);
}

/** Account for an id the importer produced (sparkasse, paypal, dkb …). */
export function accountFor(id: string): Account {
  if (id === 'excel') return { id, name: t('Книга Excel (GeldFlow 3)'), kind: 'other', color: '#1d7a46', onBudget: true };
  const b = bankInfo(id);
  return { id, name: b?.name || id, kind: b?.kind || 'bank', color: b?.color || '#6b7a90', onBudget: true, url: b?.url };
}

export const PAYPAL_LINKS = {
  report: 'https://www.paypal.com/reports/dlog',
  statements: 'https://www.paypal.com/reports/accountStatements',
};

export function defaultSettings(home = ''): Settings {
  return {
    theme: 'system',
    density: 'comfortable',
    inboxFolder: home ? home + '\\GeldFlow\\Inbox' : '',
    watchInbox: true,
    moveImported: true,
    autoApply: true,
    startWithWindows: false,
    closeToTray: true,
    notifications: true,
    autoUpdate: true,
    backupKeep: 60,
    backupFolder: home ? home + '\\GeldFlow\\Backups' : '',
    lockAfterMin: 0,
    hideAmounts: false,
    bigExpense: 15000,
    reserve: 0,
    gridShowOwners: true,
    gridHideEmpty: false,
  };
}

// ----------------------------------------------------------------------------
// System rules: merchant → category, the same for every household. Who paid is
// learned per household (cards, PayPal account, corrections) and never shipped.
// Pattern: "/regex/" on normalized words of payee+memo+type, or plain substring.
// ----------------------------------------------------------------------------
type SysRule = [name: string, pattern: string, category: string, extra?: Partial<Rule>];

const SYS: SysRule[] = [
  // income
  ['Kindergeld', '/kindergeld|familienkasse|\\bkg\\d+fk/', 'income', { sign: 'in', setOwner: SHARED }],
  ['Зарплата / пособия', '/gehalt|lohn|rente\\b|salary|ausbildungsverguetung|ausbildungsvergutung|honorar|pflegegeld|bundesagentur|jobcenter|arbeitsagentur|elterngeld|wohngeld|bafog|bafoeg/', 'income', { sign: 'in' }],
  // housing & contracts
  ['Аренда', '/\\bmiete\\b|nebenkosten|hausverwaltung|wohnungsbau|vermietung/', 'fixed', { sign: 'out' }],
  ['Коммунальные услуги', '/stadtwerke|grundversorg|strom|energie|\\beon\\b|e on energie|vattenfall|enbw|yello|gasversorg|wasserversorg/', 'fixed', { sign: 'out' }],
  ['Связь и интернет', '/telekom|festnetz|vodafone|o2 |telefonica|1 ?1 telecom|1und1|congstar|drillisch|sim24|simon ?mobile|freenet|aldi talk|lebara|lycamobile|klarmobil|pyur|unitymedia/', 'fixed'],
  ['Страховки', '/versicherung|haftpflicht|rechtsschutz|\\bwgv\\b|\\blvm\\b|allianz|\\bhuk\\b|ergo|\\baxa\\b|generali|devk|debeka|signal iduna|gothaer/', 'fixed', { sign: 'out' }],
  ['Rundfunkbeitrag', '/rundfunkbeitrag|beitragsservice/', 'fixed'],
  ['Транспортный абонемент', '/db vertrieb|dbvertrieb|db abo|deutschlandticket|d ticket|jugendbw|\\bvvs\\b|\\bmvv\\b|\\bhvv\\b|\\bbvg\\b|\\brmv\\b|\\bvrs\\b/', 'fixed'],
  ['Банк · обслуживание', '/entgeltabrechnung|kontofuhrung|kontofuehrung|rechnungsabschluss|kontoentgelt/', 'fixed'],
  ['Подписки и стриминг', '/netflix|spotify|disney|dazn|youtube premium|apple ?services|apple com bill|appledienste|google ?one|icloud|amazon ?prime|amzn ?prime|prime video|audible|deezer|crunchyroll/', 'fixed'],
  ['ИИ и софт', '/openai|chatgpt|perplexity|midjourney|anthropic|claude ai|claudeai|copilot|gemini advanced|cursor ai|mistral ai|github|digitalocean|hetzner|vercel|netlify|adguard|adobe|microsoft 365|dropbox|1password|nordvpn/', 'fixed'],
  ['Залоги (Kaution)', '/kaution|sicherheitsleist|mietsicherheit/', 'debts'],
  ['Кредиты и рассрочки', '/darlehen|tilgung|kreditrate|ratenkredit|kredit rate/', 'debts', { sign: 'out' }],
  // groceries & food out
  ['Кафе и рестораны', '/mcdonald|gastronomie|restaurant|cafe|burger ?king|imbiss|doner|doener|lieferando|wolt|uber eats|subway|pizzeria|kfc\\b|starbucks|backerei|baeckerei|baecker|backer|kantine/', 'food'],
  ['Продукты', '/edeka|kaufland|mix ?markt|\\brewe\\b|netto|penny|tegut|lebensmittel|\\baldi\\b|\\blidl\\b|norma\\b|globus|marktkauf|real\\b|denns|alnatura|bio ?company|hit markt|famila|combi\\b|nahkauf|getranke|getraenke/', 'food'],
  // health & care
  ['Аптеки и медицина', '/apotheke|pharmacy|zahnarzt|klinik|clinic|krankenhaus|gesundheit|arztpraxis|praxis dr|physiotherap|optiker|fielmann|apollo optik|krankenkasse|\\baok\\b|\\btk\\b techniker|barmer|\\bdak\\b/', 'health'],
  ['Уход и косметика', '/\\bdm\\b|dm drogerie|\\bmuller\\b|\\bmueller\\b|rossmann|drogerie|douglas|parfumerie|parfuemerie|friseur|barber|hair ?& ?beauty|hair beauty|kosmetik|nagelstudio|flaconi/', 'care'],
  // home
  ['Товары для дома', '/woolworth|\\btedi\\b|hagebau|hornbach|ikea|baumarkt|bauhaus|action ?markt|\\baction\\b|mobel|moebel|\\bobi\\b|jysk|depot\\b|poco|roller|xxxlutz|kik textil|toom/', 'home'],
  // clothes
  ['Одежда и обувь', '/\\bzara\\b|tom ?tailor|new ?yorker|ernsting|uniqlo|zalando|about ?you|deichmann|vinted|\\bc ?a\\b|\\bh ?m\\b|primark|takko|snipes|bershka|pull ?bear|esprit|s oliver|jack ?jones|nike|adidas|puma|foot ?locker|reno\\b/', 'clothes'],
  // personal / online / tech
  ['Техника и электроника', '/mediamarkt|media markt|\\bsaturn\\b|galaxus|mindfactory|notebooksbilliger|proshop|cyberport|alternate|conrad|\\bapple store|samsung|xiaomi|lenovo|logitech|steam ?games|steampowered|xsolla|playstation|nintendo|xbox/', 'personal'],
  ['Онлайн-покупки', '/amazon|amzn|\\botto\\b|ebay|aliexpress|temu|shein|wish com|kaufland ?marktplatz|lidl digital|bol com|etsy|wish/', 'personal'],
  ['Наличные', '/geldautomat|bargeld|atm withdrawal|bargeldauszahlung|\\bga nr\\b/', 'personal'],
  ['АЗС', '/tankstelle|tankshop|tankautomat|\\bshell\\b|\\baral\\b|jet tank|\\bagip\\b|\\besso\\b|totalenergies|\\bavia\\b|\\bomv\\b|\\bstar tank/', 'personal'],
  ['Табак и лото', '/zigarett|tabakwaren|tabakautomat|\\btabak\\b|tobacco|toto lotto|lotto tabak|kiosk/', 'personal'],
  // events & travel & education
  ['События и поездки', '/booking com|airbnb|eventim|hotel|kinoheld|cinema|cinemaxx|\\bkino\\b|ticketmaster|reservix|flughafen|ryanair|eurowings|lufthansa|wizz ?air|easyjet|condor|flixbus|flixtrain|\\bsncf\\b|blume|florist|blumen|fleurop/', 'events'],
  ['Образование', '/udemy|coursera|sprachkurs|hochschule|universitat|universitaet|volkshochschule|\\bvhs\\b|skillshare|duolingo|goodnotes|thalia|hugendubel/', 'education'],
];

export function systemRules(createdAt: string): Rule[] {
  let p = 500;
  return SYS.map(([name, pattern, category, extra]) => ({
    id: 'sys-' + name.toLowerCase().replace(/[^a-zа-я0-9]+/gi, '-').replace(/-+$/, ''),
    name: t(name),
    enabled: true,
    field: 'any' as const,
    pattern,
    setCategory: category,
    origin: 'system' as const,
    priority: p--,
    createdAt,
    ...extra,
  }));
}

/** Known subscriptions & contracts with cancellation links (from 3.1 serviceDefs). */
export const KNOWN_SERVICES: { name: string; match: string; url?: string; category?: string }[] = [
  { name: 'Claude', match: '/claude|anthropic/', url: 'https://claude.ai/settings/billing' },
  { name: 'ChatGPT', match: '/chatgpt|openai/', url: 'https://chatgpt.com/#settings/Subscription' },
  { name: 'Stadtwerke', match: '/stadtwerke/' },
  { name: 'Telekom Festnetz', match: '/telekom|festnetz/', url: 'https://www.telekom.de/mein-kundencenter' },
  { name: 'Deutschlandticket', match: '/db abo|dbabo|deutschlandticket|db vertrieb|dbvertrieb/', url: 'https://abo.bahn.de/' },
  { name: 'SIM24', match: '/drillisch|sim24/', url: 'https://service.sim24.de/' },
  { name: 'SIMon mobile', match: '/simon ?mobile/', url: 'https://www.simonmobile.de/' },
  { name: 'Amazon Prime', match: '/amazon ?prime|amzn ?prime/', url: 'https://www.amazon.de/primecentral' },
  { name: 'WGV Rechtsschutz', match: '/wgv|rechtsschutz/' },
  { name: 'LVM Haftpflicht', match: '/lvm|haftpflicht/' },
  { name: 'Sparkasse', match: '/entgeltabrechnung|kontofuhrung/' },
  { name: 'freenet', match: '/freenet/' },
  { name: 'Spotify', match: '/spotify/', url: 'https://www.spotify.com/de/account/subscription/' },
  { name: 'Netflix', match: '/netflix/', url: 'https://www.netflix.com/cancelplan' },
  { name: 'Disney+', match: '/disney/' },
  { name: 'YouTube Premium', match: '/youtube ?premium|google youtube/' },
  { name: 'Apple', match: '/apple ?services|apple com bill|appledienste|apple dienste/' },
  { name: 'Microsoft', match: '/microsoft|xbox/' },
  { name: 'Google One', match: '/google ?one|google storage/' },
  { name: 'Rundfunkbeitrag', match: '/rundfunkbeitrag|beitragsservice/' },
];

export function emptyDb(home = ''): Db {
  const now = new Date().toISOString();
  return {
    schema: 4,
    id: 'db-' + Math.random().toString(36).slice(2, 12),
    createdAt: now,
    updatedAt: now,
    opening: { date: now.slice(0, 7) + '-01', amount: 0 },
    people: structuredClone(DEFAULT_PEOPLE),
    categories: structuredClone(DEFAULT_CATEGORIES),
    accounts: structuredClone(DEFAULT_ACCOUNTS),
    txns: [],
    rules: systemRules(now),
    subscriptions: [],
    obligations: [],
    budgets: [],
    goals: [],
    settings: defaultSettings(home),
    imports: [],
    notices: [],
    history: [],
    setup: { done: false },
  };
}

/**
 * After the interface language changes: rename the built-in categories, rules,
 * the cash account and the special owners that still carry their default name.
 * Names the user changed stay as they are.
 */
export function relabelDefaults(db: Db, from: Lang, to: Lang) {
  if (from === to) return;
  const re = (cur: string, ru: string) => (cur === tIn(from, ru) ? tIn(to, ru) : cur);
  const RU: Record<string, [string, string]> = {
    income: ['Доходы', 'Доходы'], fixed: ['Регулярные платежи', 'Регулярные'], food: ['Продукты', 'Продукты'], care: ['Уход за собой', 'Уход'],
    home: ['Для дома', 'Для дома'], personal: ['Личные расходы', 'Личное'], health: ['Здоровье', 'Здоровье'], clothes: ['Одежда и аксессуары', 'Одежда'],
    events: ['События и поездки', 'События'], debts: ['Долги и залоги', 'Долги'], education: ['Образование', 'Учёба'], savings: ['Накопления', 'Копилка'],
  };
  for (const c of db.categories) {
    const d = RU[c.id];
    if (!d) continue;
    c.name = re(c.name, d[0]);
    if (c.short) c.short = re(c.short, d[1]);
  }
  for (const a of db.accounts) {
    if (a.id === 'cash') a.name = re(a.name, 'Наличные');
    if (a.id === 'other') a.name = re(a.name, 'Другой банк');
  }
  const sys = new Map(SYS.map(([name]) => ['sys-' + name.toLowerCase().replace(/[^a-zа-я0-9]+/gi, '-').replace(/-+$/, ''), name]));
  for (const r of db.rules) { const n = sys.get(r.id); if (n) r.name = re(r.name, n); }
}
