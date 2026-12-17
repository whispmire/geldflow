// App shell: sidebar, title bar, routing, hotkeys, theme, drag & drop, lock.
import { useEffect, useRef, useState } from 'react';
import type { Db } from '../shared/types';
import { addMonths, todayISO } from '../shared/util';
import { Icon, Logo } from './components/Icon';
import { AskHost, PromptHost, Toasts } from './components/ui';
import { TxnEditor } from './components/TxnEditor';
import { ImportResults, LockScreen, Notices, Palette, VaultScreen } from './components/Overlays';
import { setLang } from '../shared/i18n';
import { MonthGrid } from './pages/MonthGrid';
import { Overview } from './pages/Overview';
import { Transactions } from './pages/Transactions';
import { ImportPage, handleResults } from './pages/Import';
import { Subscriptions } from './pages/Subscriptions';
import { Obligations } from './pages/Obligations';
import { Analytics } from './pages/Analytics';
import { Report } from './pages/Report';
import { Plans } from './pages/Plans';
import { Rules } from './pages/Rules';
import { History } from './pages/History';
import { Settings } from './pages/Settings';
import { Onboarding } from './pages/Onboarding';
import { gf, op, run, unread, useApp, type Page } from './state';
import { t as tr } from '../shared/i18n';

const NAV: [Page, string, string][] = [
  ['month', 'Месяц', 'grid'],
  ['overview', 'Обзор', 'overview'],
  ['transactions', 'Операции', 'list'],
  ['import', 'Импорт', 'upload'],
  ['subscriptions', 'Подписки', 'repeat'],
  ['obligations', 'Возвраты и долги', 'handshake'],
  ['analytics', 'Аналитика', 'chart'],
  ['report', 'Отчёт', 'file'],
  ['plans', 'Бюджеты и цели', 'target'],
];
const NAV2: [Page, string, string][] = [
  ['rules', 'Правила', 'wand'],
  ['history', 'История', 'history'],
  ['settings', 'Настройки', 'settings'],
];

export function App() {
  const db = useApp((s) => s.db);
  const page = useApp((s) => s.page);
  const collapsed = useApp((s) => s.collapsed);
  const vault = useApp((s) => s.vault);
  const [drag, setDrag] = useState(false);
  const dragDepth = useRef(0);

  // initial load + subscriptions to main-process events
  useEffect(() => {
    gf().getDb().then((d: Db | null) => {
      if (d) { setLang(d.settings.lang); useApp.setState({ db: d, locked: d.settings.pin === 'set' }); }
      else gf().vaultState().then((v: any) => { setLang(v?.lang); useApp.setState({ vault: true }); });
    });
    gf().updateState().then((u: any) => useApp.setState({ update: u }));
    const offs = [
      gf().onDb((d: Db) => { setLang(d.settings.lang); useApp.setState({ db: d, vault: false }); }),
      gf().onNotice(() => { /* shown via db broadcast */ }),
      gf().onUpdate((u: any) => useApp.setState({ update: u })),
      gf().onImportResults((r: any[]) => handleResults(r)),
      gf().onNavigate((p: string) => useApp.getState().go(p as Page)),
    ];
    return () => offs.forEach((f) => f());
  }, []);

  // theme & density
  const theme = db?.settings.theme || 'system';
  const density = db?.settings.density || 'comfortable';
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      gf().refreshTitlebar();
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
  useEffect(() => { document.documentElement.dataset.density = density; }, [density]);

  // idle lock
  const lockAfter = db?.settings.lockAfterMin || 0;
  const hasPin = db?.settings.pin === 'set';
  useEffect(() => {
    if (!lockAfter || !hasPin) return;
    let last = Date.now();
    const bump = () => { last = Date.now(); };
    const t = setInterval(() => { if (Date.now() - last > lockAfter * 60e3) useApp.setState({ locked: true }); }, 15e3);
    for (const ev of ['mousemove', 'keydown', 'mousedown', 'wheel']) window.addEventListener(ev, bump, { passive: true });
    return () => { clearInterval(t); for (const ev of ['mousemove', 'keydown', 'mousedown', 'wheel']) window.removeEventListener(ev, bump); };
  }, [lockAfter, hasPin]);

  // hotkeys
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const st = useApp.getState();
      if (st.locked) return;
      const inInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName);
      const k = e.key.toLowerCase();
      if (e.ctrlKey && (k === 'k' || k === 'f')) { e.preventDefault(); useApp.setState({ palette: true }); }
      else if (e.ctrlKey && k === 'n') { e.preventDefault(); useApp.setState({ newTxn: {} }); }
      else if (e.ctrlKey && k === 'i') { e.preventDefault(); gf().importPick(); }
      else if (e.ctrlKey && !inInput && k === 'z' && !e.shiftKey) { e.preventDefault(); op('undo'); }
      else if (e.ctrlKey && !inInput && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); op('redo'); }
      else if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); useApp.setState({ month: addMonths(st.month, -1) }); }
      else if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); useApp.setState({ month: addMonths(st.month, 1) }); }
      else if (e.key === 'F11') { e.preventDefault(); gf().toggleFullscreen(); }
      else if (e.ctrlKey && /^[1-9]$/.test(e.key)) { e.preventDefault(); const all = [...NAV, ...NAV2]; const p = all[+e.key - 1]; if (p) st.go(p[0]); }
      else if (e.ctrlKey && k === 'b') { e.preventDefault(); toggleSidebar(); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  // global drag & drop of statements
  useEffect(() => {
    const enter = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) { dragDepth.current++; setDrag(true); } };
    const leave = () => { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDrag(false); };
    const over = (e: DragEvent) => { e.preventDefault(); };
    const drop = async (e: DragEvent) => {
      e.preventDefault();
      dragDepth.current = 0; setDrag(false);
      const files = [...(e.dataTransfer?.files || [])].filter((f) => /\.(csv|pdf)$/i.test(f.name));
      if (!files.length) { if (e.dataTransfer?.files.length) useApp.getState().toast(tr('Поддерживаются CSV и PDF выписки'), 'err'); return; }
      const r = await run(gf().importFiles(files));
      if (r) handleResults(r as any[]);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragenter', enter); window.removeEventListener('dragleave', leave); window.removeEventListener('dragover', over); window.removeEventListener('drop', drop); };
  }, []);

  if (!db && vault) return <VaultScreen />;
  if (!db) return <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}><div className="row"><Logo /><b>GeldFlow</b><Icon name="refresh" className="spin muted" size={16} /></div></div>;

  if (db.setup && !db.setup.done) return <><Onboarding db={db} /><Toasts /><AskHost /><PromptHost /></>;

  const review = db.txns.filter((t) => t.review && !t.excluded).length;
  const notes = unread(db.notices);
  const overdue = db.obligations.filter((o) => o.status === 'open' && o.due && o.due < todayISO()).length;
  const canUndo = db.history.some((h) => !h.undone && h.patches.length);
  const canRedo = db.history.some((h) => h.undone);
  const badge = (p: Page) => (p === 'transactions' && review ? <span className="badge warn" title={tr('На проверку')}>{review}</span> : p === 'obligations' && overdue ? <span className="badge warn">{overdue}</span> : null);

  return (
    <div className={'app' + (collapsed ? ' collapsed' : '') + (db.settings.hideAmounts ? ' blur' : '')}>
      <aside className="sidebar">
        <div className="brand"><Logo /><b>GeldFlow</b><small>4</small></div>
        <nav className="nav">
          {NAV.map(([p, l, i]) => (
            <button key={p} className={page === p || (p === 'transactions' && page === 'review') ? 'active' : ''} onClick={() => useApp.getState().go(p)} title={tr(l)}>
              <Icon name={i} /><span>{tr(l)}</span>{badge(p)}
            </button>
          ))}
          <div className="nav-sep" />
          {NAV2.map(([p, l, i]) => (
            <button key={p} className={page === p ? 'active' : ''} onClick={() => useApp.getState().go(p)} title={tr(l)}><Icon name={i} /><span>{tr(l)}</span></button>
          ))}
        </nav>
        <div className="side-foot nav">
          {review > 0 && <button className={page === 'review' ? 'active' : ''} onClick={() => useApp.getState().go('review')} title={tr('Проверка')}><Icon name="alert" /><span>{tr('Проверить')}</span><span className="badge warn">{review}</span></button>}
          <button onClick={toggleSidebar} title={tr('Свернуть панель (Ctrl+B)')}><Icon name="sidebar" /><span className="lbl">{tr('Свернуть')}</span></button>
        </div>
      </aside>
      <main className="main">
        <div className="titlebar">
          <button className="btn ghost sm" style={{ minWidth: 260, justifyContent: 'flex-start', color: 'var(--muted)', border: '1px solid var(--line)', background: 'var(--panel)' }} onClick={() => useApp.setState({ palette: true })}>
            <Icon name="search" />{tr('Поиск')}<span className="grow" style={{ flex: 1 }} /><span className="kbd">Ctrl K</span>
          </button>
          <div className="spacer" />
          <button className="btn ghost icon sm" title={tr('Отменить (Ctrl+Z)')} disabled={!canUndo} onClick={() => op('undo')}><Icon name="undo" /></button>
          <button className="btn ghost icon sm" title={tr('Повторить (Ctrl+Y)')} disabled={!canRedo} onClick={() => op('redo')}><Icon name="redo" /></button>
          <button className="btn ghost icon sm" title={db.settings.hideAmounts ? tr('Показать суммы') : tr('Скрыть суммы')} onClick={() => op('updateSettings', { hideAmounts: !db.settings.hideAmounts })}><Icon name={db.settings.hideAmounts ? 'eye-off' : 'eye'} /></button>
          <button className="btn ghost icon sm" title={tr('Тема')} onClick={() => op('updateSettings', { theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' })}><Icon name={document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon'} /></button>
          <button className="btn ghost icon sm notice-btn" title={tr('Уведомления')} style={{ position: 'relative' }} onClick={() => useApp.setState({ notices: !useApp.getState().notices })}>
            <Icon name="bell" />{notes > 0 && <span className="badge" style={{ position: 'absolute', top: -4, right: -6, transform: 'scale(.85)' }}>{notes}</span>}
          </button>
          {hasPin && <button className="btn ghost icon sm" title={tr('Заблокировать')} onClick={() => useApp.setState({ locked: true })}><Icon name="lock" /></button>}
        </div>
        <PageView db={db} page={page} />
      </main>
      <TxnEditor db={db} />
      <Palette db={db} />
      <Notices db={db} />
      <ImportResults db={db} />
      <AskHost />
      <PromptHost />
      <Toasts />
      <LockScreen />
      {drag && <div className="dropzone-global"><div><Icon name="upload" size={22} />{' '}{tr('Отпустите, чтобы импортировать выписки')}</div></div>}
    </div>
  );
}

function toggleSidebar() {
  const v = !useApp.getState().collapsed;
  localStorage.setItem('gf.collapsed', v ? '1' : '0');
  useApp.setState({ collapsed: v });
}

function PageView({ db, page }: { db: Db; page: Page }) {
  switch (page) {
    case 'month': return <MonthGrid db={db} />;
    case 'overview': return <Overview db={db} />;
    case 'transactions': return <Transactions db={db} />;
    case 'review': return <Transactions db={db} review />;
    case 'import': return <ImportPage db={db} />;
    case 'subscriptions': return <Subscriptions db={db} />;
    case 'obligations': return <Obligations db={db} />;
    case 'analytics': return <Analytics db={db} />;
    case 'report': return <Report db={db} />;
    case 'plans': return <Plans db={db} />;
    case 'rules': return <Rules db={db} />;
    case 'history': return <History db={db} />;
    case 'settings': return <Settings db={db} />;
    default: return <MonthGrid db={db} />;
  }
}
