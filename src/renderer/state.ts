// UI state (zustand) and a typed bridge to the main process.
import { create } from 'zustand';
import type { Db, MonthKey, Notice } from '../shared/types';
import { todayISO } from '../shared/util';

declare global {
  interface Window { gf: import('../preload/preload').GfApi }
}
export const gf = () => window.gf;

export type Page =
  | 'month' | 'overview' | 'transactions' | 'import' | 'subscriptions' | 'obligations' | 'analytics' | 'report' | 'plans' | 'rules' | 'history' | 'settings' | 'review';

export interface Toast { id: number; text: string; kind?: 'err' | 'good'; undo?: boolean }

export interface TxnFilter {
  q: string;
  month: MonthKey | 'all';
  category: string;
  owner: string;
  account: string;
  kind: 'all' | 'in' | 'out' | 'review' | 'excluded' | 'unknown';
}

interface State {
  db: Db | null;
  page: Page;
  month: MonthKey;
  collapsed: boolean;
  compact: boolean;
  toasts: Toast[];
  editTxn: string | null;
  newTxn: { date?: string; category?: string; amount?: number } | null;
  palette: boolean;
  notices: boolean;
  locked: boolean;
  /** The database file is encrypted and waits for its password. */
  vault: boolean;
  filter: TxnFilter;
  update: { status: string; version?: string; progress?: number; error?: string };
  importResults: any[];
  previews: any[];
  set: (p: Partial<State>) => void;
  go: (page: Page, extra?: Partial<State>) => void;
  toast: (text: string, kind?: Toast['kind'], undo?: boolean) => void;
  setFilter: (p: Partial<TxnFilter>) => void;
}

let tid = 1;
export const useApp = create<State>((set, get) => ({
  db: null,
  page: (localStorage.getItem('gf.page') as Page) || 'month',
  month: todayISO().slice(0, 7),
  collapsed: localStorage.getItem('gf.collapsed') === '1',
  compact: false,
  toasts: [],
  editTxn: null,
  newTxn: null,
  palette: false,
  notices: false,
  locked: false,
  vault: false,
  filter: { q: '', month: 'all', category: '', owner: '', account: '', kind: 'all' },
  update: { status: 'idle' },
  importResults: [],
  previews: [],
  set: (p) => set(p),
  go: (page, extra) => { localStorage.setItem('gf.page', page); set({ page, ...extra }); },
  toast: (text, kind, undo) => {
    const id = tid++;
    set({ toasts: [...get().toasts.slice(-3), { id, text, kind, undo }] });
    setTimeout(() => set({ toasts: get().toasts.filter((t) => t.id !== id) }), undo ? 6500 : 3800);
  },
  setFilter: (p) => set({ filter: { ...get().filter, ...p } }),
}));

/** Run a database operation in the main process. */
export async function op(name: string, ...args: unknown[]): Promise<any> {
  try {
    const r = await gf().op(name, ...args);
    if (r?.summary && !['readNotices', 'updateSettings'].includes(name)) {
      useApp.getState().toast(cap(r.summary), undefined, name !== 'undo' && name !== 'redo');
    }
    return r;
  } catch (e: any) {
    useApp.getState().toast(e?.message || String(e), 'err');
    throw e;
  }
}

export async function run<T>(p: Promise<T>, ok?: string): Promise<T | undefined> {
  try {
    const r = await p;
    if (ok) useApp.getState().toast(ok, 'good');
    return r;
  } catch (e: any) {
    useApp.getState().toast(e?.message || String(e), 'err');
    return undefined;
  }
}

export const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
export const unread = (n: Notice[]) => n.filter((x) => !x.read).length;
