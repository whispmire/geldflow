// Safe bridge between the UI and the main process.
import { contextBridge, ipcRenderer, webUtils } from 'electron';

async function call(channel: string, ...args: unknown[]) {
  const r = await ipcRenderer.invoke(channel, ...args);
  if (!r?.ok) throw new Error(r?.error || 'Ошибка');
  return r.value;
}

function on(channel: string, cb: (data: any) => void) {
  const h = (_e: unknown, data: unknown) => cb(data);
  ipcRenderer.on(channel, h);
  return () => { ipcRenderer.removeListener(channel, h); };
}

const api = {
  getDb: () => call('db:get'),
  op: (name: string, ...args: unknown[]) => call('op', name, ...args),
  importFiles: (files: File[]) => call('import:files', files.map((f) => webUtils.getPathForFile(f)).filter(Boolean)),
  importPick: () => call('import:pick'),
  setupImport: (files?: File[]) => call('setup:import', files ? files.map((f) => webUtils.getPathForFile(f)).filter(Boolean) : undefined),
  cards: () => call('cards:list'),
  packExport: () => call('pack:export'),
  packImport: () => call('pack:import'),
  importCommit: (id: string, decisions: unknown) => call('import:commit', id, decisions),
  importDiscard: (id: string) => call('import:discard', id),
  openInbox: () => call('inbox:open'),
  pickFolder: (title: string) => call('folder:pick', title),
  openUrl: (url: string) => call('open:url', url),
  openPath: (p: string) => call('open:path', p),
  exportExcel: (from: string, to: string) => call('export:excel', from, to),
  exportPdf: (from: string, to: string) => call('export:pdf', from, to),
  backups: () => call('backup:list'),
  backupNow: () => call('backup:create'),
  restore: (file: string) => call('backup:restore', file),
  backupFolder: () => call('backup:folder'),
  transferExport: (password?: string) => call('transfer:export', password),
  transferImport: (password?: string) => call('transfer:import', password),
  legacyList: () => call('legacy:list'),
  legacyMigrate: (file: string) => call('legacy:migrate', file),
  checkUpdate: () => call('update:check'),
  updateState: () => call('update:state'),
  installUpdate: () => call('update:install'),
  info: () => call('app:info'),
  setPin: (pin: string | null) => call('pin:set', pin),
  checkPin: (pin: string) => call('pin:check', pin),
  toggleFullscreen: () => call('window:fullscreen'),
  refreshTitlebar: () => call('window:titlebar'),
  onDb: (cb: (db: any) => void) => on('db', cb),
  onNotice: (cb: (n: any) => void) => on('notice', cb),
  onUpdate: (cb: (s: any) => void) => on('update-status', cb),
  onImportResults: (cb: (r: any) => void) => on('import-results', cb),
  onNavigate: (cb: (page: string) => void) => on('navigate', cb),
};

contextBridge.exposeInMainWorld('gf', api);
export type GfApi = typeof api;
