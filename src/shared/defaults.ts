import type { Account, Category, Db, Person, Rule, Settings } from './types';
import { HALF, SHARED, UNKNOWN } from './types';

export const APP_NAME = 'GeldFlow';

export const DEFAULT_PEOPLE: Person[] = [
  { id: 'danylo', name: 'Danylo', short: 'D', color: '#7c5cff' },
  { id: 'nataliia', name: 'Nataliia', short: 'N', color: '#ec5f9a' },
];

export const OWNER_SPECIAL: Record<string, { name: string; short: string; color: string }> = {
  [SHARED]: { name: 'Общие', short: 'О', color: '#2fb3a3' },
  [HALF]: { name: 'Пополам', short: '½', color: '#f0a43a' },
  [UNKNOWN]: { name: 'Не определён', short: '?', color: '#98a2b8' },
};

export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'income', name: 'Доходы', short: 'Доходы', icon: 'arrow-down-left', color: '#18a87c', kind: 'income', order: 0, legacy: 'F' },
  { id: 'fixed', name: 'Регулярные платежи', short: 'Регулярные', icon: 'calendar-clock', color: '#7c5cff', kind: 'fixed', order: 1, legacy: 'E' },
  { id: 'food', name: 'Продукты', short: 'Продукты', icon: 'basket', color: '#22a06b', kind: 'expense', order: 2, legacy: 'H' },
  { id: 'care', name: 'Уход за собой', short: 'Уход', icon: 'sparkles', color: '#e05ea7', kind: 'expense', order: 3, optional: true, legacy: 'I' },
  { id: 'home', name: 'Для дома', short: 'Для дома', icon: 'home', color: '#e08a2c', kind: 'expense', order: 4, legacy: 'J' },
  { id: 'personal', name: 'Личные расходы', short: 'Личное', icon: 'bag', color: '#5b7cfa', kind: 'expense', order: 5, optional: true, legacy: 'K' },
  { id: 'health', name: 'Здоровье', short: 'Здоровье', icon: 'heart', color: '#e5484d', kind: 'expense', order: 6, legacy: 'L' },
  { id: 'clothes', name: 'Одежда и аксессуары', short: 'Одежда', icon: 'shirt', color: '#a35bdc', kind: 'expense', order: 7, optional: true, legacy: 'M' },
  { id: 'events', name: 'События и поездки', short: 'События', icon: 'ticket', color: '#0ea5c6', kind: 'expense', order: 8, optional: true, legacy: 'N' },
  { id: 'debts', name: 'Долги и залоги', short: 'Долги', icon: 'landmark', color: '#8a6d3b', kind: 'expense', order: 9, legacy: 'O' },
  { id: 'education', name: 'Образование', short: 'Учёба', icon: 'graduation', color: '#3b82f6', kind: 'expense', order: 10, legacy: 'P' },
  { id: 'savings', name: 'Накопления', short: 'Копилка', icon: 'piggy', color: '#14b8a6', kind: 'savings', order: 11, legacy: 'C' },
];

export const DEFAULT_ACCOUNTS: Account[] = [
  { id: 'sparkasse', name: 'Sparkasse', kind: 'bank', color: '#e5202e', onBudget: true },
  { id: 'paypal', name: 'PayPal', kind: 'paypal', color: '#1d6fe0', onBudget: true },
  { id: 'cash', name: 'Наличные', kind: 'cash', color: '#6b7a90', onBudget: true },
  { id: 'excel', name: 'Excel (архив)', kind: 'other', color: '#1f8a52', onBudget: true },
];

export const PORTALS = {
  paypalReport: 'https://www.paypal.com/reports/dlog',
  paypalStatements: 'https://www.paypal.com/reports/accountStatements',
  sparkassePostbox: 'https://www.sparkasse-sha.de/de/home/onlinebanking/e_postfach/Posteingang.html?n=true&stref=servicelink',
  sparkasseAccounts: 'https://www.sparkasse-sha.de/de/home/onlinebanking/finanzuebersicht.html?n=true',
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
// System rules. Carried over from GeldFlow 3.1 (detect()/suggest()/family map).
// Pattern: "/regex/" on normalized words of payee+memo+type, or plain substring
// on the squashed text. Owners: D = danylo, N = nataliia, B = half, S = shared.
// ----------------------------------------------------------------------------
type SysRule = [name: string, pattern: string, category: string | '', owner: string | '', extra?: Partial<Rule>];

const D = 'danylo', N = 'nataliia', B = HALF, S = SHARED;

const SYS: SysRule[] = [
  // income
  ['Hans Ihro · зарплата', '/hans ?ihro/', 'income', D, { sign: 'in' }],
  ['Kindergeld', '/kindergeld|familienkasse|\\bkg\\d+fk/', 'income', S, { sign: 'in' }],
  ['Bundesagentur / Jobcenter', '/bundesagentur|jobcenter|arbeitsagentur/', 'income', N, { sign: 'in' }],
  ['Зарплата / пособия', '/gehalt|lohn|rente\\b|salary|ausbildungsverguetung|ausbildungsvergutung|honorar|pflegegeld/', 'income', '', { sign: 'in' }],
  ['AOK · выплаты', '/\\baok\\b/', 'income', N, { sign: 'in' }],
  // fixed / contracts
  ['Табак', '/zigarett|tabakwaren|tabakautomat|zigarill|cigarette|\\btabak\\b|tobacco/', 'personal', N],
  ['ZARA', '/\\bzara\\b/', 'clothes', D],
  ['Claude (через Apple)', '/apple ?services|apple com bill|appledienste|apple dienste/', 'fixed', D, { amountMin: 2200, amountMax: 2200, sign: 'out', setPayee: 'Claude' }],
  ['ИИ-подписки','/openai|chatgpt|perplexity|midjourney|anthropic|claude ai|claudeai|copilot|gemini advanced|cursor ai|mistral ai/', 'fixed', D],
  ['Cloudflare', '/cloudflare/', 'personal', D],
  ['Цифровые сервисы', '/github|digitalocean|hetzner|vercel|netlify|adguard/', 'fixed', D],
  ['Цветы', '/blume|florist|bluten|blumen|flowers|fleurop/', 'events', N],
  ['AOK · оплата', '/\\baok\\b/', 'health', N, { sign: 'out' }],
  ['Sparkasse · обслуживание', '/entgeltabrechnung|kontofuhrung|kontofuehrung|rechnungsabschluss/', 'fixed', B],
  ['Наличные', '/geldautomat|bargeld|atm withdrawal|^ga nr|\\bga nr\\b|auszahlung/', 'personal', N],
  ['АЗС и киоски', '/tankstelle|tankshop|tankautomat|\\bshell\\b|\\baral\\b|jet tank|\\bagip\\b|\\besso\\b|toto lotto|totalenergies|lotto tabak|\\bavia\\b|\\bomv\\b/', 'personal', N],
  ['Stiftung Warentest', '/stiftung ?warentest/', 'personal', D],
  ['Wizz Air', '/wizz ?air/', 'events', B],
  ['Flix / SNCF', '/flixbus|flixtrain|\\bsncf\\b|\\bflix\\b/', 'events', D],
  ['Miete', '/\\bmiete\\b/', 'fixed', B],
  ['Shop 44', '/shop ?44/', 'personal', N],
  ['K Kiosk', '/k ?kiosk/', 'personal', N],
  ['Telekom Festnetz', '/festnetz|telekom deutschland/', 'fixed', B],
  ['Stadtwerke', '/stadtwerke|grundversorg/', 'fixed', B],
  ['WGV Rechtsschutz', '/rechtsschutz|gemeindeversicher|\\bwgv\\b/', 'fixed', B],
  ['LVM Haftpflicht', '/\\blvm\\b|haftpflicht/', 'fixed', B],
  ['Rundfunkbeitrag', '/rundfunkbeitrag|beitragsservice/', 'fixed', B],
  ['DB-Abo / Deutschlandticket', '/db vertrieb|dbvertrieb|db abo|deutschlandticket|deutsche bahn|jugendbw/', 'fixed', D],
  ['SIM24 / Drillisch', '/drillisch|sim24/', 'fixed', D],
  ['freenet · залог', '/freenet.*(kaution|sicherheitsleist)|(kaution|sicherheitsleist).*freenet/', 'debts', D],
  ['freenet', '/freenet/', 'fixed', D],
  ['SIMon mobile', '/simon ?mobile/', 'fixed', N],
  ['Amazon Prime', '/amazon ?prime|amzn ?prime|prime video/', 'fixed', D],
  ['Vodafone', '/vodafone/', 'fixed', B],
  // tech & online
  ['Техника и цифровые покупки', '/mediamarkt|media markt|\\bsaturn\\b|galaxus|mindfactory|notebooksbilliger|mms e ?commerce|proshop|cyberport|apple|icloud|microsoft|\\bhonor\\b|google ?payment|google ?play|samsung|xiaomi|lenovo|huawei|nvidia|steam ?games|steampowered|xsolla|starlink|logitech|telekom ?shop|elektronik|hardware|laptop|notebook|grafikkarte/', 'personal', D],
  ['Goodnotes', '/goodnotes/', 'education', D],
  ['Amazon', '/amazon|amzn/', 'personal', D],
  ['OTTO', '/\\botto\\b/', 'personal', D],
  ['Lidl.de', '/lidl digital|lidl deutschland online|lidl de\\b|\\bldd gmbh/', 'personal', D],
  ['Kaufland Marketplace', '/kaufland ?marktplatz|kaufland ?online|kaufland ?marketplace/', 'personal', D],
  ['AliExpress / eBay', '/aliexpress|\\bebay\\b|temu|shein|wish com/', 'personal', D],
  // clothes
  ['Одежда', '/tom ?tailor|new ?yorker|ernsting|uniqlo|zalando|about ?you|scayle|t ?shirt ?factory|deichmann|vinted|\\bc ?a\\b|\\bh ?m\\b|primark|kik\\b|takko|snipes/', 'clothes', N],
  // food out
  ['Кафе и рестораны', '/mcdonald|yorma|asiamo|gastronomie|restaurant|cafe|burger ?king|imbiss|doner|doener|lieferando|subway|pizzeria|kfc\\b|starbucks|backerei|baeckerei|baecker|backer/', 'food', D],
  // groceries
  ['Продукты', '/edeka|kaufland|greiner|mix ?markt|\\brewe\\b|netto|penny|tegut|lebensmittel|\\baldi\\b|\\blidl\\b|norma\\b|globus|marktkauf|real\\b/', 'food', N],
  // health
  ['Аптеки и медицина', '/apotheke|pharmacy|zahnarzt|klinik|clinic|krankenhaus|gesundheit|meddent|arztpraxis|praxis dr|physiotherap|optiker|fielmann|rems murr gesundheit|rmg/', 'health', N],
  // care
  ['Уход и косметика', '/\\bdm\\b|dm drogerie|\\bmuller\\b|\\bmueller\\b|rossmann|drogerie|douglas|parfumerie|parfuemerie|friseur|hair ?& ?beauty|hair beauty|wittkotter|wittkoetter|kosmetik|nagelstudio/', 'care', N],
  // home
  ['Товары для дома', '/woolworth|\\btedi\\b|hagebau|hornbach|ikea|baumarkt|bauhaus|action ?markt|\\baction\\b|flexispot|mobel|moebel|obi markt|\\bobi\\b|jysk|depot\\b|kik textil/', 'home', N],
  // events & travel
  ['События и поездки', '/booking com|afisha|airbnb|eventim|hotel|kinoheld|cinema|kino\\b|ticketmaster|reservix|flughafen|ryanair|eurowings|lufthansa/', 'events', D],
  ['Образование', '/udemy|coursera|sprachkurs|hochschule|universitat|universitaet|volkshochschule|\\bvhs\\b|skillshare|duolingo/', 'education', D],
];

export function systemRules(createdAt: string): Rule[] {
  const out: Rule[] = [];
  let p = 500;
  for (const [name, pattern, category, owner, extra] of SYS) {
    out.push({
      id: 'sys-' + name.toLowerCase().replace(/[^a-zа-я0-9]+/gi, '-').replace(/-+$/, ''),
      name,
      enabled: true,
      field: 'any',
      pattern,
      setCategory: category || undefined,
      setOwner: owner || undefined,
      origin: 'system',
      priority: p--,
      createdAt,
      ...extra,
    });
  }
  // Cards (Sparkasse "Debitk.NN") identify who paid. Stronger than merchant rules.
  const cards: [string, string][] = [['0', N], ['15', D], ['1', D]];
  for (const [card, owner] of cards) {
    out.push({ id: 'sys-card-' + card, name: `Карта Debitk.${card}`, enabled: true, field: 'any', pattern: '', card, setOwner: owner, origin: 'system', priority: 800, createdAt });
  }
  // Purchases paid through PayPal belong to Danylo (the PayPal account is Danylo's).
  out.push({ id: 'sys-paypal-owner', name: 'Покупки через PayPal', enabled: true, field: 'any', pattern: '', account: 'paypal', setOwner: D, origin: 'system', priority: 700, createdAt });
  return out;
}

/** Known subscriptions & contracts with cancellation links (from 3.1 serviceDefs). */
export const KNOWN_SERVICES: { name: string; match: string; url?: string; category?: string }[] = [
  { name: 'Claude', match: '/claude|anthropic/', url: 'https://claude.ai/settings/billing' },
  { name: 'ChatGPT', match: '/chatgpt|openai/', url: 'https://chatgpt.com/#settings/Subscription' },
  { name: 'Stadtwerke', match: '/stadtwerke/' },
  { name: 'Telekom Festnetz', match: '/telekom|festnetz/', url: 'https://www.telekom.de/mein-kundencenter' },
  { name: 'Deutschlandticket', match: '/db abo|dbabo|deutschlandticket|db vertrieb|dbvertrieb/', url: 'https://abo.bahn.de/' },
  { name: 'D-Ticket JugendBW', match: '/jugendbw/' },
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
  };
}
