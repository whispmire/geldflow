// GeldFlow 4 — domain model. All money values are integer cents.

export type Cents = number;
export type ISODate = string; // YYYY-MM-DD
export type MonthKey = string; // YYYY-MM

/** Owner of an expense: a person id, or one of the special values. */
export type OwnerId = string; // person id | 'shared' | 'half' | 'unknown'
export const SHARED = 'shared';
export const HALF = 'half';
export const UNKNOWN = 'unknown';

export interface Person {
  id: string;
  name: string;
  short: string;
  color: string;
}

export type CategoryKind = 'income' | 'expense' | 'savings' | 'fixed';

export interface Category {
  id: string;
  name: string;
  short: string;
  icon: string;
  color: string;
  kind: CategoryKind;
  optional?: boolean;
  hidden?: boolean;
  order: number;
  legacy?: string;
}

export interface Account {
  id: string;
  name: string;
  kind: 'bank' | 'paypal' | 'cash' | 'other';
  color: string;
  onBudget: boolean;
  /** Online banking / export page. */
  url?: string;
}

export interface Split {
  amount: Cents;
  category: string;
  owner: OwnerId;
  note?: string;
}

export type TxnStatus = 'booked' | 'pending';

export interface Txn {
  id: string;
  date: ISODate;
  amount: Cents;
  payee: string;
  memo: string;
  category: string;
  owner: OwnerId;
  account: string;
  status: TxnStatus;
  splits?: Split[];
  excluded?: boolean;
  excludeReason?: 'duplicate' | 'transfer' | 'manual' | 'paylater';
  duplicateOf?: string;
  refundOf?: string;
  subscriptionId?: string;
  extIds?: string[];
  source: 'import' | 'manual' | 'migration' | 'auto';
  file?: string;
  card?: string;
  note?: string;
  why?: string;
  review?: string;
  locked?: { category?: boolean; owner?: boolean };
  createdAt: string;
  updatedAt: string;
}

export type RuleField = 'payee' | 'memo' | 'any';

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  field: RuleField;
  pattern: string;
  amountMin?: Cents;
  amountMax?: Cents;
  sign?: 'in' | 'out';
  account?: string;
  card?: string;
  setCategory?: string;
  setOwner?: OwnerId;
  setPayee?: string;
  exclude?: boolean;
  origin: 'user' | 'learned' | 'system';
  priority: number;
  hits?: number;
  createdAt: string;
}

export interface PricePoint {
  date: ISODate;
  amount: Cents;
}

export interface Subscription {
  id: string;
  name: string;
  match: string;
  amount: Cents;
  cycle: 'month' | 'quarter' | 'year' | 'week';
  day: number;
  owner: OwnerId;
  category: string;
  account?: string;
  active: boolean;
  start?: MonthKey;
  end?: ISODate;
  cancelBy?: ISODate;
  noticeDays?: number;
  url?: string;
  note?: string;
  history: PricePoint[];
  auto: boolean;
  confirmed: boolean;
}

export type ObligationKind = 'refund' | 'deposit' | 'paylater' | 'installment' | 'debt' | 'loan';

export interface Obligation {
  id: string;
  kind: ObligationKind;
  title: string;
  counterparty: string;
  /** Positive: we expect to receive. Negative: we must pay. */
  amount: Cents;
  settled: Cents;
  due?: ISODate;
  created: ISODate;
  owner: OwnerId;
  linkedTxn?: string;
  settlements: string[];
  installments?: { count: number; paid: number; every: 'month' | 'week'; next?: ISODate };
  status: 'open' | 'done' | 'cancelled';
  note?: string;
  auto: boolean;
}

export interface Budget {
  id: string;
  category: string;
  owner?: OwnerId;
  limit: Cents;
  rollover?: boolean;
}

export interface Goal {
  id: string;
  name: string;
  target: Cents;
  saved: Cents;
  deadline?: ISODate;
  owner: OwnerId;
  color: string;
  monthly?: Cents;
  history: { date: ISODate; amount: Cents }[];
}

export interface Settings {
  theme: 'system' | 'light' | 'dark';
  density: 'comfortable' | 'compact';
  inboxFolder: string;
  watchInbox: boolean;
  moveImported: boolean;
  autoApply: boolean;
  startWithWindows: boolean;
  closeToTray: boolean;
  notifications: boolean;
  autoUpdate: boolean;
  backupKeep: number;
  backupFolder: string;
  pin?: string;
  lockAfterMin: number;
  hideAmounts: boolean;
  bigExpense: Cents;
  reserve: Cents;
  gridShowOwners: boolean;
  gridHideEmpty: boolean;
  lastSeenVersion?: string;
}

export type Collection =
  | 'txns' | 'rules' | 'subscriptions' | 'obligations' | 'budgets' | 'goals' | 'categories' | 'accounts' | 'people';

export interface Patch {
  col: Collection;
  id: string;
  before: unknown | null;
  after: unknown | null;
}

export interface HistoryEntry {
  id: string;
  at: string;
  action: string;
  summary: string;
  patches: Patch[];
  undone?: boolean;
}

export interface ImportFile {
  id: string;
  name: string;
  hash: string;
  kind: ImportKind;
  at: string;
  added: number;
  duplicates: number;
  skipped: number;
  from?: ISODate;
  to?: ISODate;
}

export type ImportKind = 'paypal-csv' | 'sparkasse-csv' | 'paypal-pdf' | 'sparkasse-pdf' | 'bank-csv' | 'bank-pdf' | 'generic-csv' | 'unknown';

export interface Notice {
  id: string;
  at: string;
  level: 'info' | 'warn' | 'alert' | 'good';
  title: string;
  body: string;
  read: boolean;
  link?: string;
  key?: string;
}

export interface Db {
  schema: 4;
  id: string;
  createdAt: string;
  updatedAt: string;
  opening: { date: ISODate; amount: Cents };
  people: Person[];
  categories: Category[];
  accounts: Account[];
  txns: Txn[];
  rules: Rule[];
  subscriptions: Subscription[];
  obligations: Obligation[];
  budgets: Budget[];
  goals: Goal[];
  settings: Settings;
  imports: ImportFile[];
  notices: Notice[];
  history: HistoryEntry[];
  /** First-run wizard state; absent in old files means done. */
  setup?: { done: boolean; at?: string; mode?: 'wizard' | 'migration' | 'pack' };
  migration?: { from: string; at: string; file: string; txns: number; months: number; endBalance: Cents; warnings: string[] };
}

/** Parsed statement row before it becomes a Txn. */
export interface RawRow {
  date: ISODate;
  amount: Cents;
  payee: string;
  memo: string;
  type?: string;
  account: string;
  extId: string;
  relatedId?: string;
  card?: string;
  pending?: boolean;
  skip?: string;
  payLater?: boolean;
  currency?: string;
  line?: number;
}

export interface ImportCandidate {
  key: string;
  row: RawRow;
  category: string;
  owner: OwnerId;
  payee: string;
  confidence: number;
  why: string;
  duplicateOf?: string;
  mirrors?: string;
  mirrorAction?: 'exclude-existing' | 'exclude-new';
  refundOf?: string;
  settles?: string;
  subscriptionId?: string;
  accept: boolean;
  review?: string;
}

export interface ImportPreview {
  id: string;
  fileName: string;
  filePath?: string;
  kind: ImportKind;
  hash: string;
  candidates: ImportCandidate[];
  warnings: string[];
  alreadyImported: boolean;
}
