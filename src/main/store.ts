// Local persistence: atomic JSON writes, previous-version file, rotating
// compressed backups, encrypted transfer files.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import type { Db } from '../shared/types';
import { accountFor, defaultSettings, systemRules, DEFAULT_ACCOUNTS } from '../shared/defaults';

export class Store {
  db!: Db;
  private timer: NodeJS.Timeout | null = null;
  private dirty = false;
  private changesSinceBackup = 0;
  readonly file: string;
  readonly prev: string;

  constructor(readonly dir: string, private home: string) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'geldflow.json');
    this.prev = path.join(dir, 'geldflow.prev.json');
  }

  exists() {
    return fs.existsSync(this.file) || fs.existsSync(this.prev);
  }

  /** Load the database; falls back to the previous copy and then to the newest backup. */
  load(): Db | null {
    for (const f of [this.file, this.prev]) {
      try {
        if (!fs.existsSync(f)) continue;
        const db = JSON.parse(fs.readFileSync(f, 'utf8')) as Db;
        if (db?.schema === 4 && Array.isArray(db.txns)) { this.db = upgrade(db, this.home); return this.db; }
      } catch (e) {
        console.error('load failed', f, e);
      }
    }
    const b = this.listBackups()[0];
    if (b) {
      try { this.db = upgrade(readBackupFile(b.file), this.home); return this.db; } catch (e) { console.error(e); }
    }
    return null;
  }

  set(db: Db) {
    this.db = db;
    this.schedule();
  }

  schedule(delay = 350) {
    this.dirty = true;
    this.changesSinceBackup++;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), delay);
  }

  /** Atomic write: tmp file + fsync + rename, keep previous version. */
  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (!this.dirty || !this.db) return;
    const data = JSON.stringify(this.db);
    const tmp = this.file + '.tmp';
    const fd = fs.openSync(tmp, 'w');
    try { fs.writeSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    try { if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.prev); } catch { /* ignore */ }
    fs.renameSync(tmp, this.file);
    this.dirty = false;
    if (this.changesSinceBackup >= 40) this.backup('auto');
  }

  get backupDir() {
    const d = this.db?.settings.backupFolder || path.join(this.home, 'GeldFlow', 'Backups');
    try { fs.mkdirSync(d, { recursive: true }); } catch { /* ignore */ }
    return d;
  }

  backup(reason: 'auto' | 'daily' | 'manual' | 'before-household' | 'before-restore' | 'before-update' | 'before-migration' = 'auto'): string | null {
    if (!this.db) return null;
    try {
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
      const file = path.join(this.backupDir, `GF4-${stamp}-${reason}.json.gz`);
      fs.writeFileSync(file, zlib.gzipSync(JSON.stringify(this.db), { level: 9 }));
      this.changesSinceBackup = 0;
      this.rotate();
      return file;
    } catch (e) {
      console.error('backup failed', e);
      return null;
    }
  }

  /** Keep the newest N backups plus one per month and the oldest one forever. */
  rotate() {
    const keep = Math.max(10, this.db?.settings.backupKeep || 60);
    const list = this.listBackups();
    const months = new Set<string>();
    list.forEach((b, i) => {
      const m = b.date.slice(0, 7);
      const monthly = !months.has(m);
      months.add(m);
      if (i < keep || monthly || /manual|before/.test(b.file)) return;
      try { fs.unlinkSync(b.file); } catch { /* ignore */ }
    });
  }

  listBackups(): { file: string; name: string; date: string; size: number; reason: string }[] {
    let names: string[] = [];
    const dir = this.db ? this.backupDir : path.join(this.home, 'GeldFlow', 'Backups');
    try { names = fs.readdirSync(dir); } catch { return []; }
    return names
      .filter((n) => /^GF4-\d{8}-\d{6}.*\.json\.gz$/.test(n))
      .map((n) => {
        const st = fs.statSync(path.join(dir, n));
        const m = n.match(/^GF4-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-?([a-z-]*)/)!;
        return { file: path.join(dir, n), name: n, date: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`, size: st.size, reason: m[7] || 'auto' };
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }

  restore(file: string): Db {
    const db = upgrade(readBackupFile(file), this.home);
    this.backup('before-restore');
    this.db = db;
    this.dirty = true;
    this.flush();
    return db;
  }
}

export function readBackupFile(file: string, password?: string): Db {
  const buf = fs.readFileSync(file);
  return decodeTransfer(buf, password);
}

// ---------------------------------------------------------------- transfer files (.gfbackup)
const MAGIC = Buffer.from('GF4ENC1');

export function encodeTransfer(db: Db, password?: string): Buffer {
  const gz = zlib.gzipSync(JSON.stringify(db), { level: 9 });
  if (!password) return gz;
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(password, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(gz), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), enc]);
}

export function isEncrypted(buf: Buffer) {
  return buf.subarray(0, MAGIC.length).equals(MAGIC);
}

export function decodeTransfer(buf: Buffer, password?: string): Db {
  let gz = buf;
  if (isEncrypted(buf)) {
    if (!password) throw new Error('PASSWORD_REQUIRED');
    const o = MAGIC.length;
    const salt = buf.subarray(o, o + 16), iv = buf.subarray(o + 16, o + 28), tag = buf.subarray(o + 28, o + 44), enc = buf.subarray(o + 44);
    const key = crypto.scryptSync(password, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAuthTag(tag);
    try { gz = Buffer.concat([d.update(enc), d.final()]); } catch { throw new Error('Неверный пароль или файл повреждён'); }
  }
  const text = gz[0] === 0x1f && gz[1] === 0x8b ? zlib.gunzipSync(gz).toString('utf8') : gz.toString('utf8');
  const db = JSON.parse(text) as Db;
  if (db?.schema !== 4 || !Array.isArray(db.txns)) throw new Error('Файл не является базой GeldFlow 4');
  return db;
}

// ---------------------------------------------------------------- PIN
export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(12);
  const h = crypto.scryptSync(pin, salt, 32);
  return salt.toString('hex') + ':' + h.toString('hex');
}
export function checkPin(pin: string, stored: string): boolean {
  const [s, h] = stored.split(':');
  if (!s || !h) return false;
  const calc = crypto.scryptSync(pin, Buffer.from(s, 'hex'), 32);
  return crypto.timingSafeEqual(calc, Buffer.from(h, 'hex'));
}

/** Forward-compatible upgrade of older schema-4 files (new fields, new system rules). */
export function upgrade(db: Db, home: string): Db {
  db.settings = { ...defaultSettings(home), ...db.settings };
  for (const k of ['rules', 'subscriptions', 'obligations', 'budgets', 'goals', 'imports', 'notices', 'history', 'people', 'categories', 'accounts', 'txns'] as const) {
    if (!Array.isArray((db as any)[k])) (db as any)[k] = [];
  }
  // refresh system rules (keep user's enabled/disabled choice). Rules that decided
  // *who* paid (cards, accounts, owners) were household-specific in 4.0 — they
  // become the household's own rules instead of disappearing.
  const fresh = systemRules(new Date().toISOString());
  const freshIds = new Set(fresh.map((r) => r.id));
  const state = new Map(db.rules.filter((r) => r.origin === 'system').map((r) => [r.id, r.enabled]));
  const adopted = db.rules
    .filter((r) => r.origin === 'system' && !freshIds.has(r.id) && (r.setOwner || r.card || r.account))
    .map((r) => ({ ...r, id: r.id.replace(/^sys-/, 'hh-'), origin: 'user' as const }));
  db.rules = [
    ...db.rules.filter((r) => r.origin !== 'system' && !adopted.some((a) => a.id === r.id)),
    ...adopted,
    ...fresh.map((r) => ({ ...r, enabled: state.has(r.id) ? state.get(r.id)! : true })),
  ];
  // files from 4.0 had people from the start: they are set up
  if (!db.setup) db.setup = { done: db.people.length > 0 || db.txns.length > 0, mode: db.migration ? 'migration' : undefined };
  for (const a of DEFAULT_ACCOUNTS) if (!db.accounts.some((x) => x.id === a.id)) db.accounts.push(structuredClone(a));
  // every account used by an operation must exist (e.g. a bank first seen in a statement)
  for (const id of new Set(db.txns.map((t) => t.account))) if (id && !db.accounts.some((x) => x.id === id)) db.accounts.push(accountFor(id));
  return db;
}
