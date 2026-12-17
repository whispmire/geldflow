// GeldFlow 4 — Electron main process.
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, powerMonitor, shell, Tray, screen } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import log from 'electron-log/main';
import { autoUpdater } from 'electron-updater';
import type { BankLink, Db, FintsStep, ImportCandidate, ImportPreview, RawRow, Txn } from '../shared/types';
import { accountFor, emptyDb } from '../shared/defaults';
import { getLang, langFromLocale, setLang, t } from '../shared/i18n';
import * as hh from '../shared/household';
import { applyPack, parsePack, type HouseholdPack } from '../shared/household';
import * as ops from '../shared/ops';
import { classify, inputOf } from '../shared/rules';
import { buildPreview } from '../shared/matching';
import { buildLedger } from '../shared/ledger';
import { forecast, budgetStates } from '../shared/analytics';
import { monthSubscriptions } from '../shared/subscriptions';
import { addDays, diffDays, money, monthOf, todayISO, uid, dateDe, nowIso } from '../shared/util';
import { Store, decodeTransfer, encodeTransfer, hashPin, checkPin, isEncrypted, upgrade } from './store';
import { bestSource, findLegacySources, migrateWorkbook } from './migrate';
import { parseAny } from './importers/any';
import { bankOfBlz, blzOfIban, searchBanks, validIban } from './importers/bankdir';
import { CancelledError, Flow, connect as fintsConnect, fetchStatements, loadLib, reopen, type Deps } from './fints/session';
import { excelReport, htmlReport } from './reports';
import { t as tr } from '../shared/i18n';

log.initialize();
log.transports.file.level = 'info';
Object.assign(console, log.functions);

const APP_ID = 'com.whispmire.geldflow';
// GF_TEST_HOME isolates a test profile (data, backups, inbox) from the real one.
const TEST_HOME = process.env.GF_TEST_HOME;
if (TEST_HOME) app.setPath('userData', path.join(TEST_HOME, 'AppData', 'GeldFlow'));
const HOME = TEST_HOME || os.homedir();
const isDev = !app.isPackaged && !!process.env.VITE_DEV_URL;
// After a background update the installer restarts GeldFlow with --updated; it returns to the tray
// if it was there when the update was installed (marked by this file).
const restartHiddenFile = () => path.join(app.getPath('userData'), 'restart-hidden');
const restartHidden = (() => { try { fs.unlinkSync(restartHiddenFile()); return true; } catch { return false; } })();
const startHidden = process.argv.includes('--hidden') || (process.argv.includes('--updated') && restartHidden);
/** Page or action asked for on the command line: the report shortcut and the taskbar jump list. */
const launchAction = (argv: string[]) => (argv.includes('--report') ? 'report' : argv.includes('--import') ? 'import' : null);
const startAction = launchAction(process.argv);

app.setAppUserModelId(APP_ID);
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let store: Store;
const previews = new Map<string, ImportPreview>();
let updateState: { status: string; version?: string; progress?: number; error?: string } = { status: 'idle' };

const asset = (name: string) => (app.isPackaged ? path.join(process.resourcesPath, 'assets', name) : path.join(__dirname, '..', '..', 'assets', name));

// ------------------------------------------------------------------ data
function publicDb(): Db {
  const db = store.db;
  return {
    ...db,
    settings: { ...db.settings, pin: db.settings.pin ? 'set' : undefined },
    bankLinks: db.bankLinks?.map(({ bankingInfo: _b, ...l }) => l),
  };
}

function broadcast() {
  win?.webContents.send('db', publicDb());
}

function save() {
  store.schedule();
  broadcast();
}

function notify(title: string, body: string, level: 'info' | 'warn' | 'alert' | 'good' = 'info', key?: string, link?: string) {
  const n = ops.addNotice(store.db, { title, body, level, key, link });
  if (!n) return;
  win?.webContents.send('notice', n);
  if (store.db.settings.notifications && Notification.isSupported() && (!win || !win.isVisible() || !win.isFocused())) {
    const nn = new Notification({ title, body, icon: asset('icon.png'), silent: level === 'info' });
    nn.on('click', () => { showWindow(); if (link) win?.webContents.send('navigate', link); });
    nn.show();
  }
}

async function initData() {
  const dir = app.getPath('userData');
  store = new Store(dir, HOME);
  if (store.needsPassword()) { setLang(readUi().lang); return; } // encrypted: opened later with the password
  const db = store.load();
  if (db) { setLang(db.settings.lang); return; }
  // First run: migrate the previous version automatically.
  const src = bestSource();
  const pack = readHouseholdPack();
  if (src) {
    try {
      const r = await migrateWorkbook(src, pack);
      store.db = upgrade(r.db, HOME);
      store.schedule(0);
      store.flush();
      store.backup('before-migration');
      ops.addNotice(store.db, {
        level: 'good', title: tr('Данные GeldFlow 3 перенесены'),
        body: tr('{txns} операций за {months} мес., остаток {2}. Источник: {3}', { txns: r.txns, months: r.months, '2': money(r.endBalance), '3': path.basename(src.file) }), key: 'migrated',
      });
      log.info('migrated', src.file, r.txns, r.endBalance, r.warnings);
      return;
    } catch (e) {
      log.error('migration failed', e);
    }
  }
  // a new installation speaks the language of Windows (Russian, German, otherwise English)
  setLang(langFromLocale(app.getLocale()));
  store.db = upgrade(emptyDb(HOME), HOME);
  store.db.settings.lang = getLang();
  if (pack) { applyPack(store.db, pack); store.db.history = []; }
  store.schedule(0);
  store.flush();
}

/** Optional household file (people + own rules) next to the backups, e.g. from another PC. */
function householdFile() { return path.join(HOME, 'GeldFlow', 'household.json'); }
function readHouseholdPack(): HouseholdPack | null {
  try {
    if (!fs.existsSync(householdFile())) return null;
    const p = parsePack(fs.readFileSync(householdFile(), 'utf8'));
    log.info('household pack', p.people.length, 'people', p.rules.length, 'rules');
    return p;
  } catch (e) { log.warn('household pack ignored', e); return null; }
}

// ------------------------------------------------------------------ window
const stateFile = () => path.join(app.getPath('userData'), 'window.json');
/** Interface language kept outside the database, so the password screen of an encrypted database speaks it too. */
const uiFile = () => path.join(app.getPath('userData'), 'ui.json');
function readUi(): { lang?: string; version?: string } {
  try { return JSON.parse(fs.readFileSync(uiFile(), 'utf8')); } catch { return {}; }
}
function writeUi() {
  const next = { lang: store.db?.settings.lang || 'ru', version: app.getVersion() };
  const cur = readUi();
  if (cur.lang === next.lang && cur.version === next.version) return;
  try { fs.writeFileSync(uiFile(), JSON.stringify(next)); } catch { /* ignore */ }
}
function loadBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    const area = screen.getDisplayMatching(b).workArea;
    if (b.x >= area.x - 50 && b.y >= area.y - 50 && b.width > 600) return b;
  } catch { /* ignore */ }
  return null;
}
function saveBounds() {
  if (!win || win.isDestroyed()) return;
  try { fs.writeFileSync(stateFile(), JSON.stringify({ ...win.getNormalBounds(), max: win.isMaximized() })); } catch { /* ignore */ }
}

function themeColors() {
  const t = store?.db?.settings.theme || 'system';
  const dark = t === 'dark' || (t === 'system' && nativeTheme.shouldUseDarkColors);
  return dark ? { bg: '#0f1020', fg: '#e8e6ff' } : { bg: '#f6f5fc', fg: '#2a2550' };
}

// Test aid: GF_SHOT=<dir> captures every page (light + dark) and quits.
async function selfShots(dir: string) {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  fs.mkdirSync(dir, { recursive: true });
  win?.webContents.setBackgroundThrottling(false);
  win?.show(); win?.focus();
  await wait(2500);
  const shot = async (name: string) => {
    win?.webContents.invalidate(); await wait(150);
    fs.writeFileSync(path.join(dir, name + '.png'), (await win!.webContents.capturePage()).toPNG());
  };
  if (startAction) { await shot('launch-' + startAction); log.info('self-launch', startAction, win?.isMaximized() ? 'maximized' : 'normal'); }
  // encrypted database: shoot the password screen, then unlock like a user (GF_SHOT_PASSWORD)
  if (!store.db) {
    await shot('vault');
    const pw = process.env.GF_SHOT_PASSWORD || '';
    await win!.webContents.executeJavaScript(`(() => { const el = document.querySelector('.lock input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(pw)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await wait(200);
    await win!.webContents.executeJavaScript(`document.querySelector('.lock button.primary').click()`);
    await wait(2500);
    log.info('self-vault', store.db ? 'unlocked' : 'still locked');
    if (!store.db) { await shot('vault-error'); app.exit(1); return; }
  }
  // first-run wizard: walk through it like a user would
  if (store.db.setup && !store.db.setup.done) {
    const js = (code: string) => win!.webContents.executeJavaScript(code);
    const click = (text: string) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(text)}) && !x.disabled); if (b) b.click(); return !!b; })()`);
    const type = (i: number, v: string) => js(`(() => { const el = document.querySelectorAll('.onb input.input')[${i}]; if (!el) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    const steps: string[] = [];
    await shot('onb-1-welcome');
    steps.push('start:' + await click(tr('Начать'))); await wait(500);
    await type(0, 'Anna'); await type(1, 'Ben'); await wait(300);
    await shot('onb-2-people');
    steps.push('people:' + await click(tr('Дальше'))); await wait(500);
    await shot('onb-3-banks');
    steps.push('banks:' + await click(tr('Дальше'))); await wait(900);
    if (process.env.GF_IMPORT) { const r = await importFiles(process.env.GF_IMPORT.split(';'), 'setup'); broadcast(); steps.push('import:' + r.map((x: any) => x.status + '/' + (x.summary?.add ?? x.error)).join(',')); }
    await wait(600);
    await shot('onb-4-statements');
    steps.push('stmt:' + (await click(tr('Дальше')) || await click(tr('Пропустить')))); await wait(900);
    await shot('onb-5-cards-or-balance');
    if (await js(`!!document.querySelector('.onb h2') && document.querySelector('.onb h2').textContent === ${JSON.stringify(tr('Чья это карта?'))}`)) {
      await click('Anna'); await wait(500); await shot('onb-5b-card-assigned');
      steps.push('cards:' + await click(tr('Дальше'))); await wait(600);
    }
    await type(0, '1.234,56'); await wait(200);
    await shot('onb-6-balance');
    steps.push('balance:' + await click(tr('Дальше'))); await wait(600);
    await shot('onb-7-done');
    steps.push('finish:' + await click(tr('Открыть GeldFlow'))); await wait(1500);
    log.info('self-wizard', steps.join(' '), JSON.stringify({ people: store.db.people.map((p) => p.name), txns: store.db.txns.length, setup: store.db.setup, opening: store.db.opening }));
  }
  const pages = ['month', 'overview', 'transactions', 'import', 'subscriptions', 'obligations', 'analytics', 'report', 'plans', 'rules', 'history', 'settings'];
  for (const theme of ['light', 'dark'] as const) {
    ops.updateSettings(store.db, { theme }); broadcast();
    for (const p of pages) {
      win?.webContents.send('navigate', p);
      await wait(1100);
      win?.webContents.invalidate();
      await wait(150);
      const img = await win!.webContents.capturePage();
      fs.writeFileSync(path.join(dir, `${theme}-${p}.png`), img.toPNG());
      if (p === 'report') log.info('self-report', await win!.webContents.executeJavaScript(`(() => { const f = document.querySelector('.report-frame'); return f ? 'srcdoc=' + f.srcdoc.length + ' h=' + f.clientHeight + ' text=' + (f.contentDocument && f.contentDocument.body ? f.contentDocument.body.innerText.length : -1) : 'no frame'; })()`));
    }
  }
  if (process.env.GF_IMPORT && !store.db.imports.length) {
    const res = await importFiles(process.env.GF_IMPORT.split(';'), 'pick');
    log.info('self-import', JSON.stringify(res.map((r: any) => ({ file: path.basename(r.file || ''), status: r.status, summary: r.summary, error: r.error }))));
  }
  ops.updateSettings(store.db, { theme: 'system' }); store.schedule(0); store.flush();
  app.exit(0);
}

function createWindow() {
  const b = loadBounds();
  const c = themeColors();
  win = new BrowserWindow({
    width: b?.width || 1440,
    height: b?.height || 900,
    x: b?.x, y: b?.y,
    minWidth: 980, minHeight: 640,
    show: false,
    title: 'GeldFlow',
    icon: asset('icon.ico'),
    backgroundColor: c.bg,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: c.fg, height: 44 },
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      webSecurity: true,
    },
  });
  // maximize() also shows a window, so a start in the tray maximizes on the first show instead
  if (!b || b.max || startAction === 'report') {
    if (startHidden) win.once('show', () => win?.maximize());
    else win.maximize();
  }
  win.setMenu(null);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://') && !(isDev && url.startsWith(process.env.VITE_DEV_URL!))) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); }
  });
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12' && !app.isPackaged) win?.webContents.toggleDevTools();
  });
  if (isDev) win.loadURL(process.env.VITE_DEV_URL!);
  else win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.webContents.on('console-message', (e: any) => { if ((e.level === 'error' || e.level === 3) && e.message) log.warn('renderer:', e.message); });
  if (process.env.GF_SHOT) win.webContents.once('did-finish-load', () => void selfShots(process.env.GF_SHOT!));
  win.once('ready-to-show', () => { if (!startHidden) win?.show(); });
  win.on('close', (e) => {
    saveBounds();
    if (!quitting && store.db?.settings.closeToTray) {
      e.preventDefault();
      win?.hide();
      if (!store.db.notices.some((n) => n.key === 'tray-hint')) {
        notify(tr('GeldFlow работает в фоне'), tr('Приложение свернуто в трей и продолжает следить за папкой выписок.'), 'info', 'tray-hint');
      }
    }
  });
  win.on('enter-full-screen', () => win?.webContents.send('fullscreen', true));
  win.on('leave-full-screen', () => win?.webContents.send('fullscreen', false));
  if (startAction) win.webContents.once('did-finish-load', () => setTimeout(() => runLaunchAction(startAction), 400));
  // an update that is ready is installed once the window goes to the tray
  win.on('hide', () => scheduleBackgroundInstall());
  win.on('resize', debounce(saveBounds, 600));
  win.on('move', debounce(saveBounds, 600));
}

function showWindow() {
  if (!win) createWindow();
  if (win!.isMinimized()) win!.restore();
  win!.show();
  win!.focus();
}

function runLaunchAction(action: string | null) {
  if (action === 'report') { showWindow(); win?.webContents.send('navigate', 'report'); }
  else if (action === 'import') { showWindow(); if (store.db) void pickAndImport(); }
}

/** Taskbar / Start menu jump list: the report and an import one click away. */
function applyJumpList() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  try {
    app.setUserTasks([
      { program: process.execPath, arguments: '--report', iconPath: process.execPath, iconIndex: 0, title: tr('Отчёт'), description: tr('Открыть отчёт семейного бюджета') },
      { program: process.execPath, arguments: '--import', iconPath: process.execPath, iconIndex: 0, title: tr('Импортировать выписку…'), description: tr('Загрузить выписку банка или PayPal') },
    ]);
  } catch (e) { log.warn('jump list', e); }
}

function applyTitleBar() {
  if (!win) return;
  const c = themeColors();
  try { win.setTitleBarOverlay({ color: '#00000000', symbolColor: c.fg, height: 44 }); } catch { /* ignore */ }
  win.setBackgroundColor(c.bg);
}

function createTray() {
  const img = nativeImage.createFromPath(asset('tray.png'));
  tray = new Tray(img.isEmpty() ? nativeImage.createFromPath(asset('icon.png')).resize({ width: 16 }) : img);
  tray.setToolTip('GeldFlow');
  const menu = Menu.buildFromTemplate([
    { label: tr('Открыть GeldFlow'), click: showWindow },
    { label: tr('Отчёт'), click: () => runLaunchAction('report') },
    { label: tr('Импортировать выписку…'), click: async () => { showWindow(); await pickAndImport(); } },
    { label: tr('Открыть папку выписок'), click: () => { ensureInbox(); shell.openPath(store.db.settings.inboxFolder); } },
    { type: 'separator' },
    { label: tr('Создать резервную копию'), click: () => { const f = store.backup('manual'); if (f) notify(tr('Резервная копия создана'), path.basename(f), 'good'); } },
    { label: tr('Проверить обновления'), click: () => checkUpdates(true) },
    { type: 'separator' },
    { label: tr('Выход'), click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
  tray.on('click', () => (win?.isVisible() && win.isFocused() ? win.hide() : showWindow()));
}

function applyLogin() {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: store.db.settings.startWithWindows, args: ['--hidden'] });
}

// ------------------------------------------------------------------ import
function sha1(buf: Buffer) { return crypto.createHash('sha1').update(buf).digest('hex'); }

async function parseFile(file: string): Promise<ImportPreview> {
  const buf = fs.readFileSync(file);
  const name = path.basename(file);
  const res = await parseAny(name, new Uint8Array(buf));
  const h = sha1(buf);
  const p = buildPreview(store.db, res.rows, { fileName: name, kind: res.kind, hash: h, filePath: file, warnings: res.warnings });
  p.alreadyImported = store.db.imports.some((i) => i.hash === h);
  previews.set(p.id, p);
  return p;
}

function summarize(p: ImportPreview) {
  const c = p.candidates;
  return {
    total: c.length,
    add: c.filter((x) => x.accept).length,
    dup: c.filter((x) => x.duplicateOf).length,
    skip: c.filter((x) => !x.accept && !x.duplicateOf).length,
    review: c.filter((x) => x.accept && x.review).length,
  };
}

function commit(p: ImportPreview, decisions: Record<string, Partial<ImportCandidate>> = {}) {
  const r = ops.commitImport(store.db, p, decisions);
  previews.delete(p.id);
  // subscriptions may have new charges / prices
  try { ops.runSubscriptionDetection(store.db); } catch (e) { log.warn(e); }
  save();
  return r;
}

function moveProcessed(file: string) {
  if (!store.db.settings.moveImported) return;
  const inbox = store.db.settings.inboxFolder;
  if (!inbox || path.dirname(path.resolve(file)).toLowerCase() !== path.resolve(inbox).toLowerCase()) return;
  const dir = path.join(inbox, tr('Импортировано'));
  fs.mkdirSync(dir, { recursive: true });
  let target = path.join(dir, path.basename(file));
  if (fs.existsSync(target)) target = path.join(dir, `${path.parse(file).name}-${Date.now()}${path.extname(file)}`);
  try { fs.renameSync(file, target); } catch (e) { log.warn('move failed', e); }
}

/** Import files: auto-apply (with undo) or return previews for confirmation. */
async function importFiles(files: string[], source: 'drop' | 'inbox' | 'pick' | 'setup') {
  const results: any[] = [];
  for (const f of files) {
    try {
      const p = await parseFile(f);
      const s = summarize(p);
      if (p.alreadyImported && s.add === 0) {
        results.push({ file: path.basename(f), status: 'already', summary: s });
        moveProcessed(f);
        continue;
      }
      if (store.db.settings.autoApply || source === 'inbox' || source === 'setup') {
        if (!store.db.settings.autoApply && source === 'inbox') {
          results.push({ file: path.basename(f), status: 'preview', preview: p, summary: s });
          notify(tr('Новая выписка'), tr('{0}: {add} новых операций ждут подтверждения', { '0': path.basename(f), add: s.add }), 'info', undefined, 'import');
          continue;
        }
        const r = commit(p);
        moveProcessed(f);
        results.push({ file: path.basename(f), status: 'done', summary: s, historyId: r.entry?.id });
        if (source === 'inbox') {
          notify(tr('Выписка импортирована'), tr('{0}: добавлено {add}, повторов {dup}{3}', { '0': path.basename(f), add: s.add, dup: s.dup, '3': s.review ? tr(', проверить {review}', { review: s.review }) : '' }), s.review ? 'warn' : 'good', undefined, s.review ? 'review' : 'import');
        }
      } else {
        results.push({ file: path.basename(f), status: 'preview', preview: p, summary: s });
      }
    } catch (e: any) {
      log.error('import failed', f, e);
      results.push({ file: path.basename(f), status: 'error', error: String(e?.message || e) });
      if (source === 'inbox') notify(tr('Не удалось импортировать'), `${path.basename(f)}: ${e?.message || e}`, 'alert');
    }
  }
  return results;
}

async function pickAndImport() {
  const r = await dialog.showOpenDialog(win!, {
    title: tr('Выписки банка или PayPal'),
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: tr('Выписки'), extensions: ['csv', 'pdf', 'xml', 'sta', 'mt940', 'zip', 'txt', 'CSV', 'PDF', 'XML', 'STA', 'ZIP'] }],
  });
  if (r.canceled) return [];
  const res = await importFiles(r.filePaths, 'pick');
  win?.webContents.send('import-results', res);
  return res;
}

// ---- inbox watcher
let watcher: fs.FSWatcher | null = null;
const pending = new Map<string, NodeJS.Timeout>();
function ensureInbox() {
  const dir = store.db.settings.inboxFolder || path.join(HOME, 'GeldFlow', 'Inbox');
  if (!store.db.settings.inboxFolder) store.db.settings.inboxFolder = dir;
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* ignore */ }
  return dir;
}
const isStatement = (n: string) => /\.(csv|pdf|xml|sta|mt940|zip)$/i.test(n) && !n.startsWith('~$') && !n.startsWith('.');

function queueInbox(file: string) {
  if (pending.has(file)) clearTimeout(pending.get(file)!);
  pending.set(file, setTimeout(async () => {
    pending.delete(file);
    try {
      if (!fs.existsSync(file)) return;
      const s1 = fs.statSync(file).size;
      await new Promise((r) => setTimeout(r, 800));
      if (!fs.existsSync(file) || fs.statSync(file).size !== s1) return queueInbox(file);
      const res = await importFiles([file], 'inbox');
      win?.webContents.send('import-results', res);
    } catch (e) { log.error(e); }
  }, 1200));
}

function startWatcher() {
  watcher?.close();
  watcher = null;
  if (!store.db.settings.watchInbox) return;
  const dir = ensureInbox();
  try {
    for (const n of fs.readdirSync(dir)) if (isStatement(n)) queueInbox(path.join(dir, n));
    watcher = fs.watch(dir, (_ev, name) => {
      if (name && isStatement(String(name))) queueInbox(path.join(dir, String(name)));
    });
    watcher.on('error', (e) => log.warn('watch error', e));
  } catch (e) { log.error('watch failed', e); }
}

// ------------------------------------------------------------------ reminders
function runChecks() {
  const db = store.db;
  const today = todayISO();
  const month = monthOf(today);
  try {
    // subscriptions: upcoming in 2 days, price increase, cancellation deadline
    for (const x of monthSubscriptions(db, month, today)) {
      const d = diffDays(today, x.due);
      if (x.state === 'upcoming' && d >= 0 && d <= 2) notify(tr('Скоро списание: {name}', { name: x.sub.name }), `${money(x.sub.amount)} · ${dateDe(x.due)}`, 'info', `due:${x.sub.id}:${x.due}`, 'subscriptions');
      if (x.increase && x.paid) notify(tr('Подорожание: {name}', { name: x.sub.name }), tr('Цена выросла на {0} — теперь {1}', { '0': money(x.increase), '1': money(x.lastAmount || 0) }), 'warn', `inc:${x.sub.id}:${x.paid.id}`, 'subscriptions');
    }
    for (const s of db.subscriptions) {
      if (!s.active) continue;
      if (s.cancelBy) {
        const d = diffDays(today, s.cancelBy);
        if (d >= 0 && d <= 14) notify(tr('Срок отмены: {name}', { name: s.name }), tr('Отменить нужно до {0} (осталось {d} дн.)', { '0': dateDe(s.cancelBy), d }), 'warn', `cancel:${s.id}:${s.cancelBy}`, 'subscriptions');
      }
      if (s.end) {
        const d = diffDays(today, s.end);
        if (d >= 0 && d <= 21) notify(tr('Заканчивается: {name}', { name: s.name }), tr('Договор действует до {0}', { '0': dateDe(s.end) }), 'info', `end:${s.id}:${s.end}`, 'subscriptions');
      }
    }
    // obligations
    for (const o of db.obligations.filter((o) => o.status === 'open' && o.due)) {
      const d = diffDays(today, o.due!);
      const left = o.amount - o.settled;
      if (d < 0) notify(tr('Просрочено: {title}', { title: o.title }), tr('{0} {1} с {2}', { '0': left > 0 ? tr('Ожидается') : tr('К оплате'), '1': money(Math.abs(left)), '2': dateDe(o.due!) }), 'alert', `ob-late:${o.id}:${o.due}`, 'obligations');
      else if (d <= 3) notify(`${left > 0 ? tr('Ожидается возврат') : tr('Скоро оплата')}: ${o.title}`, tr('{0} до {1}', { '0': money(Math.abs(left)), '1': dateDe(o.due!) }), 'warn', `ob-due:${o.id}:${o.due}`, 'obligations');
    }
    // budgets
    for (const b of budgetStates(db, month, today)) {
      const cat = db.categories.find((c) => c.id === b.budget.category)?.name || tr('Все расходы');
      if (b.ratio >= 1) notify(tr('Бюджет превышен: {cat}', { cat }), tr('{0} из {1}', { '0': money(b.spent), '1': money(b.limit) }), 'alert', `bud100:${b.budget.id}:${month}`, 'budgets');
      else if (b.ratio >= 0.85) notify(tr('Бюджет почти исчерпан: {cat}', { cat }), tr('{0} из {1} ({2}%)', { '0': money(b.spent), '1': money(b.limit), '2': Math.round(b.ratio * 100) }), 'warn', `bud85:${b.budget.id}:${month}`, 'budgets');
    }
    // forecast
    const f = forecast(db, buildLedger(db), today);
    if (f.endOfMonth < 0) notify(tr('Прогноз: минус к концу месяца'), tr('Ожидаемый остаток {0}. Стоит сократить необязательные расходы.', { '0': money(f.endOfMonth) }), 'alert', `neg:${month}`, 'analytics');
    // big expenses in the last 3 days
    const big = db.settings.bigExpense || 0;
    if (big > 0) for (const t of db.txns) if (!t.excluded && t.amount <= -big && t.date >= addDays(today, -3)) notify(tr('Крупная трата: {payee}', { payee: t.payee }), `${money(t.amount)} · ${dateDe(t.date)}`, 'info', `big:${t.id}`, 'transactions');
    // a card nobody has claimed yet (two or more people)
    for (const c of hh.unassignedCards(db)) notify(tr('Чья карта …{card}?', { card: c.card }), tr('В выписке {count} оплат этой картой ({1}). Укажите владельца в «Настройки → Семья», чтобы расходы делились правильно.', { count: c.count, '1': c.samples.join(', ') }), 'info', `card:${c.account}:${c.card}`, 'settings');
    // online banking: a week without fetching
    for (const l of db.bankLinks || []) {
      if (l.lastFetch && diffDays(l.lastFetch.slice(0, 10), today) >= 7) notify(tr('Обновите операции: {bankName}', { bankName: l.bankName }), tr('Неделю не загружались операции из банка. Откройте «Импорт» → «Банк онлайн» → «Обновить».'), 'info', `fints:${l.id}:${today.slice(0, 7)}:${Math.ceil(+today.slice(8) / 7)}`, 'import');
    }
    // statements reminder: no import for 14 days
    const lastImport = db.imports.map((i) => i.at).sort().pop();
    if (lastImport && diffDays(lastImport.slice(0, 10), today) >= 14) notify(tr('Пора загрузить выписки'), tr('Последний импорт был больше двух недель назад. Скачайте свежие выписки банка и PayPal — ссылки на странице «Импорт».'), 'info', `stmt:${today.slice(0, 7)}:${+today.slice(8) > 15 ? 2 : 1}`, 'import');
  } catch (e) { log.error('checks failed', e); }
  store.schedule();
  broadcast();
}

// ------------------------------------------------------------------ updates
function sendUpdate(s: typeof updateState) {
  updateState = s;
  win?.webContents.send('update-status', s);
}

/** Quits and runs the downloaded installer silently; GeldFlow starts again by itself. */
function installUpdateNow(background: boolean) {
  log.info('installing update', updateState.version || '', background ? '(in the background)' : '');
  if (background) { try { fs.writeFileSync(restartHiddenFile(), '1'); } catch { /* ignore */ } }
  quitting = true;
  saveBounds();
  try { if (store.db) store.flush(); } catch (e) { log.error(e); }
  // GF_UPDATE_FEED test runs check the installed files and do not restart the app
  autoUpdater.quitAndInstall(true, !process.env.GF_UPDATE_FEED);
}

/** A ready update is installed by itself while GeldFlow sits in the tray, so nobody has to download anything. */
let bgInstallTimer: NodeJS.Timeout | null = null;
function scheduleBackgroundInstall() {
  if (updateState.status !== 'ready' || bgInstallTimer) return;
  bgInstallTimer = setTimeout(() => {
    bgInstallTimer = null;
    if (updateState.status === 'ready' && !win?.isVisible() && !fintsBusy()) installUpdateNow(true);
  }, 30e3);
}

function setupUpdater() {
  autoUpdater.logger = log;
  const feed = process.env.GF_UPDATE_FEED;
  if (feed && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(feed)) { autoUpdater.setFeedURL({ provider: 'generic', url: feed }); log.info('update feed (test)', feed); }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.on('checking-for-update', () => sendUpdate({ status: 'checking' }));
  autoUpdater.on('update-available', (i) => sendUpdate({ status: 'downloading', version: i.version, progress: 0 }));
  autoUpdater.on('update-not-available', () => sendUpdate({ status: 'latest' }));
  autoUpdater.on('download-progress', (p) => sendUpdate({ ...updateState, status: 'downloading', progress: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (i) => {
    store.flush();
    store.backup('before-update');
    sendUpdate({ status: 'ready', version: i.version });
    if (!win?.isVisible()) scheduleBackgroundInstall();
    else notify(tr('Доступна версия {version}', { version: i.version }), tr('Обновление загружено. Оно установится само, когда GeldFlow будет свернут в трей, или нажмите «Перезапустить» в настройках.'), 'good', `upd:${i.version}`, 'settings');
  });
  autoUpdater.on('error', (e) => sendUpdate({ status: 'error', error: String(e?.message || e).slice(0, 300) }));
}

async function checkUpdates(manual = false) {
  if (!app.isPackaged) { sendUpdate({ status: 'dev' }); return; }
  if (!manual && !store.db.settings.autoUpdate) return;
  try { await autoUpdater.checkForUpdates(); } catch (e: any) { sendUpdate({ status: 'error', error: String(e?.message || e) }); }
}

// ------------------------------------------------------------------ PDF
async function renderPdf(html: string): Promise<Buffer> {
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    return await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0, bottom: 0, left: 0, right: 0 }, preferCSSPageSize: true });
  } finally { w.destroy(); }
}

// ------------------------------------------------------------------ IPC
type OpFn = (db: Db, ...args: any[]) => any;
const OPS: Record<string, OpFn> = {
  updateTxns: (db, ids: string[], patch, opts) => ops.updateTxns(db, ids, patch, opts),
  deleteTxns: (db, ids: string[]) => ops.deleteTxns(db, ids),
  splitTxn: (db, id: string, splits) => ops.splitTxn(db, id, splits),
  addTxn: (db, p: Partial<Txn> & { date: string; amount: number }) => {
    const t = ops.newTxn({ account: 'cash', source: 'manual', payee: '', memo: '', ...p });
    if (!p.category || !p.owner) {
      const c = classify(db, inputOf(t));
      if (!p.category) t.category = c.category;
      if (!p.owner) t.owner = c.owner;
      t.why = c.why;
    }
    t.locked = { category: !!p.category, owner: !!p.owner };
    return ops.createTxn(db, t);
  },
  putRule: (db, r) => ops.putRule(db, r),
  removeRule: (db, id) => ops.removeRule(db, id),
  applyRules: (db, o) => ops.applyRulesToHistory(db, o),
  putSubscription: (db, s) => ops.putSubscription(db, s),
  removeSubscription: (db, id) => ops.removeSubscription(db, id),
  detectSubscriptions: (db) => ops.runSubscriptionDetection(db),
  linkSubscription: (db, sid, ids) => ops.linkSubscription(db, sid, ids),
  putItem: (db, col, item, label) => ops.putItem(db, col, item, label),
  removeItem: (db, col, id, label) => ops.removeItem(db, col, id, label),
  expectRefund: (db, id, amount, due, note) => ops.expectRefund(db, id, amount, due, note),
  settleObligation: (db, ob, t) => ops.settleObligation(db, ob, t),
  setOpening: (db, date, amount) => ops.setOpening(db, date, amount),
  undo: (db) => ops.undo(db),
  redo: (db) => ops.redo(db),
  readNotices: (db, ids?: string[]) => { for (const n of db.notices) if (!ids || ids.includes(n.id)) n.read = true; },
  clearNotices: (db) => { db.notices = []; },
  reviewed: (db, ids: string[]) => {
    const ch = new ops.Change(db);
    for (const id of ids) { const t = ch.get<Txn>('txns', id); if (t?.review) ch.put('txns', { ...t, review: undefined, updatedAt: nowIso() }); }
    return ch.commit('review', tr('проверено: {length}', { length: ids.length }));
  },
  setupHousehold: (db, input) => hh.setupHousehold(db, input),
  finishSetup: (db) => { hh.finishSetup(db); },
  addPerson: (db, name: string, color?: string) => { hh.addPerson(db, name, color); },
  removePerson: (db, id: string) => hh.removePerson(db, id),
  assignCard: (db, card: string, owner: string, account?: string) => hh.assignCard(db, card, owner, account),
  learnHistory: (db) => hh.learnFromHistory(db),
  setBalanceNow: (db, amount: number) => { hh.setBalanceNow(db, amount); },
  updateSettings: (db, patch) => {
    delete patch.pin;
    ops.updateSettings(db, patch);
    if ('startWithWindows' in patch) applyLogin();
    if ('watchInbox' in patch || 'inboxFolder' in patch) setTimeout(startWatcher, 50);
    if ('theme' in patch) setTimeout(applyTitleBar, 50);
  },
};

// ------------------------------------------------------------------ online banking (FinTS)
// The product registration number from the German banking industry (free, per program).
const FINTS_PRODUCT_ID = process.env.GF_FINTS_PRODUCT_ID || '';
const flows = new Map<string, Flow>();
const fintsBusy = () => flows.size > 0;

async function fintsDeps(): Promise<Deps> {
  return { lib: await loadLib(), productId: (store.db.settings.fintsProductId || FINTS_PRODUCT_ID).trim(), productVersion: app.getVersion().split('.').slice(0, 2).join('.') };
}

function startFlow(id: string, run: (flow: Flow) => Promise<FintsStep>) {
  if (!/^[\w-]{4,64}$/.test(id) || flows.has(id)) throw new Error('bad flow id');
  const flow = new Flow((step) => win?.webContents.send('fints', { id, step }), id);
  flows.set(id, flow);
  run(flow)
    .then((step) => flow.show(step))
    .catch((e) => {
      log.warn('fints', e?.message || e);
      flow.show({ kind: 'error', message: e instanceof CancelledError ? tr('Отменено') : String(e?.message || e) });
    })
    .finally(() => setTimeout(() => flows.delete(id), 30_000));
  return true;
}

/** Bookings from the bank go through the same preview/commit as statement files. */
function importBankRows(link: BankLink, rows: RawRow[]) {
  if (!rows.length) return { added: 0, dup: 0, review: 0, preview: false };
  const name = tr('{bankName} · онлайн', { bankName: link.bankName });
  const h = sha1(Buffer.from(rows.map((r) => r.extId).sort().join('|')));
  const p = buildPreview(store.db, rows, { fileName: name, kind: 'fints', hash: h, warnings: [] });
  const s = summarize(p);
  if (s.add === 0) return { added: 0, dup: s.dup, review: 0, preview: false };
  if (!store.db.settings.autoApply) {
    previews.set(p.id, p);
    win?.webContents.send('import-results', [{ file: name, status: 'preview', preview: p, summary: s }]);
    return { added: s.add, dup: s.dup, review: s.review, preview: true };
  }
  commit(p);
  win?.webContents.send('import-results', [{ file: name, status: 'done', summary: s }]);
  return { added: s.add, dup: s.dup, review: s.review, preview: false };
}

function doneStep(link: BankLink, r: ReturnType<typeof importBankRows>): FintsStep {
  const message = r.added
    ? r.preview ? tr('Найдено новых операций: {added}. Проверьте и подтвердите их на странице «Импорт».', { added: r.added }) : tr('Добавлено новых операций: {added}{1}.', { added: r.added, '1': r.dup ? tr(', повторов пропущено: {dup}', { dup: r.dup }) : '' })
    : tr('Новых операций нет — всё уже загружено.');
  return { kind: 'done', message: `${link.bankName}: ${message}`, added: r.added, review: r.review };
}

function saveLink(link: BankLink) {
  store.db.bankLinks = [...(store.db.bankLinks || []).filter((l) => l.id !== link.id), link];
  for (const a of link.accounts) if (a.enabled && !store.db.accounts.some((x) => x.id === a.account)) store.db.accounts.push(accountFor(a.account));
  save();
}

function fintsLookup(q: string) {
  const s = String(q || '').trim();
  const blz = blzOfIban(s) || (/^\d{8}$/.test(s.replace(/\s/g, '')) ? s.replace(/\s/g, '') : undefined);
  if (blz) {
    const b = bankOfBlz(blz);
    return { exact: { blz, name: b?.name || '', url: b?.url || '' }, ibanValid: blzOfIban(s) ? validIban(s) : undefined, list: [] };
  }
  return { exact: null, list: searchBanks(s) };
}

function handle(channel: string, fn: (...a: any[]) => any) {
  ipcMain.handle(channel, async (e, ...args) => {
    if (!win || e.sender !== win.webContents) throw new Error('forbidden');
    try { return { ok: true, value: await fn(...args) }; } catch (err: any) {
      log.warn(channel, err);
      return { ok: false, error: String(err?.message || err) };
    }
  });
}

function registerIpc() {
  handle('db:get', () => (store.db ? publicDb() : null));
  // encrypted database
  handle('vault:state', () => ({ locked: !store.db, encrypted: store.encrypted || store.needsPassword(), lang: getLang() }));
  handle('vault:unlock', async (password: string) => {
    if (store.db) return true;
    try { store.unlock(String(password || '')); } catch (e: any) {
      await new Promise((r) => setTimeout(r, 700));
      throw new Error(e?.message === 'WRONG_PASSWORD' ? t('Неверный пароль') : String(e?.message || e));
    }
    startServices();
    applyTitleBar();
    broadcast();
    return true;
  });
  handle('vault:set', async (password: string | null, current?: string) => {
    if (store.encrypted && !store.checkPassword(String(current || ''))) { await new Promise((r) => setTimeout(r, 700)); throw new Error(t('Текущий пароль неверный')); }
    if (password != null && String(password).length < 6) throw new Error(t('Пароль — не короче 6 символов'));
    store.backup('manual');
    const n = store.setPassword(password ? String(password) : null);
    log.info('database encryption', password ? 'on' : 'off', 'backups re-encoded:', n);
    broadcast();
    return { backups: n, encrypted: store.encrypted };
  });
  handle('op', (name: string, ...args: any[]) => {
    const fn = OPS[name];
    if (!fn) throw new Error(tr('Неизвестная операция ') + name);
    const lang = store.db.settings.lang;
    const r = fn(store.db, ...args);
    save();
    if (store.db.settings.lang !== lang) { setLang(store.db.settings.lang); writeUi(); tray?.destroy(); tray = null; createTray(); applyJumpList(); }
    if (r && typeof r === 'object' && 'patches' in r) return { summary: r.summary };
    if (r && typeof r === 'object' && 'entry' in r) return { summary: r.entry?.summary, ...Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'entry' && k !== 'file')) };
    return null;
  });
  handle('import:files', (files: string[]) => importFiles(files.filter((f) => typeof f === 'string' && fs.existsSync(f)), 'drop'));
  handle('import:pick', () => pickAndImport());
  handle('setup:import', async (files?: string[]) => {
    let list = (files || []).filter((f) => typeof f === 'string' && fs.existsSync(f));
    if (!files) {
      const r = await dialog.showOpenDialog(win!, { title: tr('Выписки банка или PayPal'), properties: ['openFile', 'multiSelections'], filters: [{ name: tr('Выписки'), extensions: ['csv', 'pdf', 'xml', 'sta', 'mt940', 'zip', 'txt', 'CSV', 'PDF', 'XML', 'STA', 'ZIP'] }] });
      if (r.canceled) return [];
      list = r.filePaths;
    }
    const res = await importFiles(list, 'setup');
    broadcast();
    return res.map((x) => ({ file: x.file, status: x.status, error: x.error, summary: x.summary, kind: x.preview?.kind }));
  });
  handle('cards:list', () => hh.cardsOf(store.db));
  handle('pack:export', async () => {
    const r = await dialog.showSaveDialog(win!, { title: tr('Сохранить настройки семьи'), defaultPath: path.join(app.getPath('documents'), 'GeldFlow household.json'), filters: [{ name: 'GeldFlow', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, JSON.stringify(hh.exportPack(store.db), null, 2));
    shell.showItemInFolder(r.filePath);
    return r.filePath;
  });
  handle('pack:import', async () => {
    const r = await dialog.showOpenDialog(win!, { title: tr('Загрузить настройки семьи'), properties: ['openFile'], filters: [{ name: 'GeldFlow', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const pack = parsePack(fs.readFileSync(r.filePaths[0], 'utf8'));
    store.backup('before-household');
    const res = applyPack(store.db, pack);
    save();
    return { summary: res.entry?.summary, people: res.people, rules: res.rules };
  });
  handle('import:commit', (id: string, decisions: Record<string, Partial<ImportCandidate>>) => {
    const p = previews.get(id);
    if (!p) throw new Error(tr('Предпросмотр устарел, загрузите файл ещё раз'));
    const r = commit(p, decisions || {});
    if (p.filePath) moveProcessed(p.filePath);
    return { summary: r.entry?.summary, added: r.file.added };
  });
  handle('import:discard', (id: string) => previews.delete(id));
  handle('inbox:open', () => shell.openPath(ensureInbox()));
  handle('folder:pick', async (title: string) => {
    const r = await dialog.showOpenDialog(win!, { title, properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('open:url', (url: string) => { if (/^https:\/\/[^\s]+$/.test(url)) shell.openExternal(url); });
  handle('open:path', (p: string) => {
    const allowed = [store.db.settings.inboxFolder, store.backupDir, app.getPath('userData')].filter(Boolean).map((x) => path.resolve(x).toLowerCase());
    if (allowed.some((a) => path.resolve(p).toLowerCase().startsWith(a))) shell.openPath(p);
  });
  handle('export:excel', async (from: string, to: string) => {
    const r = await dialog.showSaveDialog(win!, { title: tr('Отчёт Excel'), defaultPath: path.join(app.getPath('documents'), `GeldFlow ${from}–${to}.xlsx`), filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, await excelReport(store.db, from, to));
    shell.showItemInFolder(r.filePath);
    return r.filePath;
  });
  handle('export:pdf', async (from: string, to: string) => {
    const r = await dialog.showSaveDialog(win!, { title: tr('Отчёт PDF'), defaultPath: path.join(app.getPath('documents'), `GeldFlow ${from}–${to}.pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, await renderPdf(htmlReport(store.db, from, to)));
    shell.openPath(r.filePath);
    return r.filePath;
  });
  handle('backup:list', () => store.listBackups());
  handle('backup:create', () => store.backup('manual'));
  handle('backup:restore', (file: string) => {
    if (!store.listBackups().some((b) => b.file === file)) throw new Error(tr('Копия не найдена'));
    store.restore(file);
    broadcast();
    startWatcher();
    return true;
  });
  handle('backup:folder', () => shell.openPath(store.backupDir));
  handle('transfer:export', async (password?: string) => {
    const r = await dialog.showSaveDialog(win!, { title: tr('Файл переноса GeldFlow'), defaultPath: path.join(app.getPath('documents'), tr('GeldFlow-перенос-{0}.geldflow', { '0': todayISO() })), filters: [{ name: 'GeldFlow', extensions: ['geldflow'] }] });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, encodeTransfer(store.db, password || undefined));
    shell.showItemInFolder(r.filePath);
    return r.filePath;
  });
  handle('transfer:import', async (password?: string) => {
    const r = await dialog.showOpenDialog(win!, { title: tr('Открыть файл переноса или копию'), properties: ['openFile'], filters: [{ name: 'GeldFlow', extensions: ['geldflow', 'gz', 'json'] }] });
    if (r.canceled) return null;
    const buf = fs.readFileSync(r.filePaths[0]);
    if (isEncrypted(buf) && !password) return { needPassword: true };
    const db = upgrade(decodeTransfer(buf, password || undefined), HOME);
    store.backup('before-restore');
    store.db = db;
    store.schedule(0); store.flush();
    broadcast(); startWatcher();
    return { ok: true, txns: db.txns.length };
  });
  handle('legacy:list', () => findLegacySources());
  handle('legacy:migrate', async (file: string) => {
    const src = findLegacySources().find((s) => s.file === file);
    if (!src) throw new Error(tr('Источник не найден'));
    const r = await migrateWorkbook(src, hh.exportPack(store.db)); // keep this household's people and rules
    store.backup('before-migration');
    // keep settings and user-made rules
    r.db.settings = { ...store.db.settings };
    r.db.rules = [...r.db.rules.filter((x) => x.origin === 'system'), ...store.db.rules.filter((x) => x.origin !== 'system')];
    store.db = upgrade(r.db, HOME);
    store.schedule(0); store.flush();
    broadcast();
    return { txns: r.txns, months: r.months, endBalance: r.endBalance, warnings: r.warnings };
  });
  handle('update:check', () => checkUpdates(true));
  handle('update:state', () => updateState);
  handle('update:install', () => installUpdateNow(false));
  handle('app:info', () => ({
    version: app.getVersion(), dataDir: app.getPath('userData'), backupDir: store.backupDir, inbox: ensureInbox(),
    migration: store.db.migration, platform: process.platform, packaged: app.isPackaged,
  }));
  handle('pin:set', (pin: string | null) => { store.db.settings.pin = pin ? hashPin(pin) : undefined; save(); return true; });
  handle('pin:check', (pin: string) => !store.db.settings.pin || checkPin(pin, store.db.settings.pin));
  handle('window:fullscreen', () => { win?.setFullScreen(!win.isFullScreen()); return win?.isFullScreen(); });
  handle('window:isFullscreen', () => !!win?.isFullScreen());
  const monthArg = (m: unknown) => { if (typeof m !== 'string' || !/^\d{4}-\d{2}$/.test(m)) throw new Error('bad month'); return m; };
  handle('report:html', (from: string, to: string) => htmlReport(store.db, monthArg(from), monthArg(to)));
  handle('report:print', async (from: string, to: string) => {
    const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
    try {
      await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(htmlReport(store.db, monthArg(from), monthArg(to))));
      await new Promise<void>((res, rej) => w.webContents.print({ printBackground: true }, (ok, reason) => (ok || /cancel/i.test(reason) ? res() : rej(new Error(reason)))));
    } finally { w.destroy(); }
  });
  handle('window:titlebar', () => applyTitleBar());
  // online banking
  handle('fints:lookup', (q: string) => fintsLookup(q));
  handle('fints:connect', (id: string, p: { blz: string; url: string; userId: string; customerId?: string; pin: string }) => startFlow(id, async (flow) => {
    const { link, client } = await fintsConnect(flow, await fintsDeps(), p);
    saveLink(link);
    const r = await fetchStatements(flow, client, link);
    saveLink(link);
    return doneStep(link, importBankRows(link, r.rows));
  }));
  handle('fints:fetch', (id: string, linkId: string, pin: string) => startFlow(id, async (flow) => {
    const link = store.db.bankLinks?.find((l) => l.id === linkId);
    if (!link) throw new Error(tr('Подключение не найдено'));
    try {
      const client = reopen(await fintsDeps(), link, pin);
      const r = await fetchStatements(flow, client, link);
      saveLink(link);
      return doneStep(link, importBankRows(link, r.rows));
    } catch (e: any) {
      if (!(e instanceof CancelledError)) { link.lastError = String(e?.message || e); saveLink(link); }
      throw e;
    }
  }));
  handle('fints:answer', (id: string, value: unknown) => { flows.get(id)?.answer(value); return true; });
  handle('fints:cancel', (id: string) => { flows.get(id)?.cancel(); return true; });
  handle('fints:account', (linkId: string, key: string, enabled: boolean) => {
    const link = store.db.bankLinks?.find((l) => l.id === linkId);
    const a = link?.accounts.find((x) => x.key === key);
    if (!link || !a) throw new Error(tr('Счёт не найден'));
    a.enabled = !!enabled;
    saveLink(link);
    return true;
  });
  handle('fints:remove', (linkId: string) => {
    store.db.bankLinks = (store.db.bankLinks || []).filter((l) => l.id !== linkId);
    save();
    return true;
  });
  handle('fints:available', async () => !!(store.db.settings.fintsProductId || FINTS_PRODUCT_ID));
}

// ------------------------------------------------------------------ lifecycle
function debounce<T extends (...a: any[]) => void>(fn: T, ms: number) {
  let t: NodeJS.Timeout | null = null;
  return (...a: Parameters<T>) => { if (t) clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

app.on('second-instance', (_e, argv) => { const a = launchAction(argv); if (a) runLaunchAction(a); else showWindow(); });
app.on('window-all-closed', () => { /* stay in tray */ if (!store?.db?.settings.closeToTray) app.quit(); });
app.on('before-quit', () => { quitting = true; try { store?.flush(); } catch (e) { log.error(e); } });

app.whenReady().then(async () => {
  await initData();
  registerIpc();
  nativeTheme.on('updated', applyTitleBar);
  createWindow();
  if (store.db) startServices();
  else log.info('database is encrypted, waiting for the password');
});

/** Everything that needs the (unlocked) database. */
let servicesStarted = false;
function startServices() {
  if (servicesStarted) return;
  servicesStarted = true;
  setLang(store.db.settings.lang);
  const prevVersion = readUi().version;
  if (prevVersion && prevVersion !== app.getVersion()) {
    log.info('updated', prevVersion, '→', app.getVersion());
    notify(tr('GeldFlow обновлён до версии {version}', { version: app.getVersion() }), tr('Обновление установлено автоматически, данные на месте.'), 'good', `updated:${app.getVersion()}`);
  }
  writeUi();
  applyJumpList();
  // daily backup
  const last = store.listBackups()[0];
  if (!last || Date.now() - Date.parse(last.date) > 20 * 3600e3) store.backup('daily');
  createTray();
  applyLogin();
  startWatcher();
  setupUpdater();
  setTimeout(runChecks, 5000);
  setInterval(runChecks, 60 * 60e3);
  setTimeout(() => checkUpdates(false), 15000);
  setInterval(() => checkUpdates(false), 4 * 3600e3);
  setInterval(() => { const l = store.listBackups()[0]; if (!l || Date.now() - Date.parse(l.date) > 24 * 3600e3) store.backup('daily'); }, 3600e3);
  powerMonitor.on('resume', () => { runChecks(); checkUpdates(false); });
  powerMonitor.on('suspend', () => store.flush());
  powerMonitor.on('shutdown', () => store.flush());
  log.info('GeldFlow started', app.getVersion(), store.encrypted ? '(encrypted)' : '');
}

process.on('uncaughtException', (e) => log.error('uncaught', e));
process.on('unhandledRejection', (e) => log.error('unhandled', e));
void uid;
