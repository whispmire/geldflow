// Local persistence: atomic JSON writes, previous-version file, rotating
// compressed backups, encrypted transfer files.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import type { Db } from '../shared/types';
import { accountFor, defaultSettings, systemRules, DEFAULT_ACCOUNTS } from '../shared/defaults';
import { t as tr } from '../shared/i18n';

// Encrypted database file: magic + salt(16) + iv(12) + tag(16) + AES-256-GCM(gzip(json)).
const DB_MAGIC = Buffer.from('GF4DB1');
const KDF = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const isEncryptedDb = (buf: Buffer) => buf.length > DB_MAGIC.length && buf.subarray(0, DB_MAGIC.length).equals(DB_MAGIC);

export function sealDb(json: string, key: Buffer, salt: Buffer): Buffer {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(zlib.gzipSync(json, { level: 6 })), c.final()]);
  return Buffer.concat([DB_MAGIC, salt, iv, c.getAuthTag(), enc]);
}

export const saltOf = (buf: Buffer) => buf.subarray(DB_MAGIC.length, DB_MAGIC.length + 16);
export const deriveKey = (password: string, salt: Buffer) => crypto.scryptSync(password.normalize('NFC'), salt, 32, KDF);

export function openDb(buf: Buffer, key: Buffer): string {
  const o = DB_MAGIC.length;
  const iv = buf.subarray(o + 16, o + 28), tag = buf.subarray(o + 28, o + 44), enc = buf.subarray(o + 44);
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  let gz: Buffer;
  try { gz = Buffer.concat([d.update(enc), d.final()]); } catch { throw new Error('WRONG_PASSWORD'); }
  return zlib.gunzipSync(gz).toString('utf8');
}

export class Store {
  db!: Db;
  /** Encryption key while the database is unlocked (null = not encrypted). */
  private key: Buffer | null = null;
  private salt: Buffer | null = null;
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

  get encrypted() { return !!this.key; }

  /** The database on disk is encrypted and no password was given yet. */
  needsPassword(): boolean {
    if (this.key) return false;
    for (const f of [this.file, this.prev]) {
      try { if (fs.existsSync(f) && isEncryptedDb(fs.readFileSync(f).subarray(0, 16))) return true; } catch { /* ignore */ }
    }
    return false;
  }

  private parse(buf: Buffer): Db {
    const text = isEncryptedDb(buf) ? (() => { if (!this.key) throw new Error('PASSWORD_REQUIRED'); return openDb(buf, this.key); })() : buf.toString('utf8');
    const db = JSON.parse(text) as Db;
    if (db?.schema !== 4 || !Array.isArray(db.txns)) throw new Error('not a GeldFlow 4 file');
    return db;
  }

  /** Load the database; falls back to the previous copy and then to the newest backup. */
  load(): Db | null {
    if (this.needsPassword()) return null;
    for (const f of [this.file, this.prev]) {
      try {
        if (!fs.existsSync(f)) continue;
        this.db = upgrade(this.parse(fs.readFileSync(f)), this.home);
        return this.db;
      } catch (e) {
        console.error('load failed', f, e);
      }
    }
    for (const b of this.listBackups().slice(0, 5)) {
      try { this.db = upgrade(this.readBackup(b.file), this.home); return this.db; } catch (e) { console.error(e); }
    }
    return null;
  }

  /** Open an encrypted database with its password. Throws WRONG_PASSWORD. */
  unlock(password: string): Db {
    const f = [this.file, this.prev].find((x) => fs.existsSync(x) && isEncryptedDb(fs.readFileSync(x).subarray(0, 16)));
    if (!f) throw new Error(tr('База не зашифрована'));
    const buf = fs.readFileSync(f);
    const salt = Buffer.from(saltOf(buf));
    const key = deriveKey(password, salt);
    openDb(buf, key); // throws WRONG_PASSWORD
    this.key = key;
    this.salt = salt;
    const db = this.load();
    if (!db) throw new Error(tr('Не удалось прочитать базу'));
    return db;
  }

  /** Turn encryption on, change the password, or turn it off (null). Re-encodes the backups too. */
  setPassword(password: string | null): number {
    const oldKey = this.key, oldSalt = this.salt;
    const newSalt = password ? crypto.randomBytes(16) : null;
    const newKey = password && newSalt ? deriveKey(password, newSalt) : null;
    // backups first: read each with the old key, write it with the new one
    let n = 0;
    for (const b of this.listBackups()) {
      try {
        this.key = oldKey; this.salt = oldSalt;
        const db = this.readBackup(b.file, true);
        this.key = newKey; this.salt = newSalt;
        const tmp = b.file + '.tmp';
        fs.writeFileSync(tmp, this.encodeBackup(db));
        fs.renameSync(tmp, b.file);
        n++;
      } catch (e) { console.warn('backup not re-encoded', b.name, e); }
    }
    this.key = newKey; this.salt = newSalt;
    this.dirty = true;
    this.flush();
    // the previous copy must not keep an old (or unencrypted) version
    try { fs.writeFileSync(this.prev, this.encode(JSON.stringify(this.db))); } catch { /* ignore */ }
    return n;
  }

  /** Checks a password against the key in use (for changing or removing it). */
  checkPassword(password: string): boolean {
    if (!this.key || !this.salt) return true;
    return crypto.timingSafeEqual(deriveKey(password, this.salt), this.key);
  }

  private encode(json: string): Buffer {
    return this.key && this.salt ? sealDb(json, this.key, this.salt) : Buffer.from(json, 'utf8');
  }

  private encodeBackup(db: Db): Buffer {
    const json = JSON.stringify(db);
    return this.key && this.salt ? sealDb(json, this.key, this.salt) : zlib.gzipSync(json, { level: 9 });
  }

  /** Reads a backup: plain gzip, a transfer file or an encrypted database copy. */
  readBackup(file: string, anyKey = false): Db {
    const buf = fs.readFileSync(file);
    if (isEncryptedDb(buf)) {
      if (!this.key) throw new Error('PASSWORD_REQUIRED');
      try { return this.parse(buf); } catch (e) {
        if (anyKey) throw e;
        throw new Error(tr('Эта копия зашифрована другим паролем'));
      }
    }
    return decodeTransfer(buf);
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
    const data = this.encode(JSON.stringify(this.db));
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
      fs.writeFileSync(file, this.encodeBackup(this.db));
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
    const db = upgrade(this.readBackup(file), this.home);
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
    try { gz = Buffer.concat([d.update(enc), d.final()]); } catch { throw new Error(tr('Неверный пароль или файл повреждён')); }
  }
  const text = gz[0] === 0x1f && gz[1] === 0x8b ? zlib.gunzipSync(gz).toString('utf8') : gz.toString('utf8');
  const db = JSON.parse(text) as Db;
  if (db?.schema !== 4 || !Array.isArray(db.txns)) throw new Error(tr('Файл не является базой GeldFlow 4'));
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
