// Data safety: atomic save, recovery from a damaged file, backups, encrypted transfer, PIN.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store, encodeTransfer, decodeTransfer, isEncrypted, hashPin, checkPin } from '../src/main/store';
import { emptyDb } from '../src/shared/defaults';
import { newTxn } from '../src/shared/ops';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gf4-test-'));

function sample() {
  const db = emptyDb('');
  db.txns.push(newTxn({ date: '2026-03-02', amount: -1234, payee: 'Testmarkt', memo: '', category: 'food', owner: 'anna', account: 'cash', source: 'manual' } as any));
  return db;
}

describe('store', () => {
  it('saves and loads, recovering from a damaged main file', () => {
    const dir = tmp();
    const s = new Store(path.join(dir, 'data'), dir);
    s.set(sample()); s.flush();
    s.set({ ...s.db, txns: [...s.db.txns] }); s.flush(); // second write creates the .prev copy
    fs.writeFileSync(s.file, '{ broken');
    const s2 = new Store(path.join(dir, 'data'), dir);
    const db = s2.load();
    expect(db?.txns).toHaveLength(1);
  });

  it('creates and restores backups', () => {
    const dir = tmp();
    const s = new Store(path.join(dir, 'data'), dir);
    s.set(sample()); s.flush();
    const file = s.backup('manual')!;
    expect(fs.existsSync(file)).toBe(true);
    s.db.txns = []; s.schedule(0); s.flush();
    const restored = s.restore(file);
    expect(restored.txns).toHaveLength(1);
    expect(s.listBackups().some((b) => b.reason === 'before-restore')).toBe(true);
  });

  it('round-trips an encrypted transfer file', () => {
    const db = sample();
    const enc = encodeTransfer(db, 'geheim');
    expect(isEncrypted(enc)).toBe(true);
    expect(decodeTransfer(enc, 'geheim').txns).toHaveLength(1);
    expect(() => decodeTransfer(enc, 'falsch')).toThrow();
    const plain = encodeTransfer(db);
    expect(isEncrypted(plain)).toBe(false);
    expect(decodeTransfer(plain).txns[0].payee).toBe('Testmarkt');
  });

  it('checks PINs against a hash', () => {
    const h = hashPin('2468');
    expect(h).not.toContain('2468');
    expect(checkPin('2468', h)).toBe(true);
    expect(checkPin('1357', h)).toBe(false);
  });

  it('encrypts the database, the previous copy and the backups with a password', () => {
    const dir = tmp();
    const data = path.join(dir, 'data');
    const s = new Store(data, dir);
    s.set(sample()); s.flush();
    s.backup('manual');
    s.set({ ...s.db, txns: [...s.db.txns] }); s.flush();
    expect(fs.readFileSync(s.file, 'utf8')).toContain('Testmarkt');
    const n = s.setPassword('richtig-geheim');
    expect(n).toBe(1); // the manual backup was re-encrypted
    expect(s.encrypted).toBe(true);
    for (const f of [s.file, s.prev, ...s.listBackups().map((b) => b.file)]) {
      const raw = fs.readFileSync(f);
      expect(raw.subarray(0, 6).toString()).toBe('GF4DB1');
      expect(raw.includes(Buffer.from('Testmarkt'))).toBe(false);
    }
    // a fresh start cannot read it without the password
    const s2 = new Store(data, dir);
    expect(s2.needsPassword()).toBe(true);
    expect(s2.load()).toBeNull();
    expect(() => s2.unlock('falsch')).toThrow('WRONG_PASSWORD');
    const db = s2.unlock('richtig-geheim');
    expect(db.txns[0].payee).toBe('Testmarkt');
    expect(s2.restore(s2.listBackups()[0].file).txns).toHaveLength(1);
    // change the password, then turn encryption off again
    expect(s2.checkPassword('falsch')).toBe(false);
    expect(s2.checkPassword('richtig-geheim')).toBe(true);
    s2.setPassword('neues-passwort');
    const s3 = new Store(data, dir);
    expect(() => s3.unlock('richtig-geheim')).toThrow('WRONG_PASSWORD');
    s3.unlock('neues-passwort');
    expect(s3.listBackups().every((b) => s3.readBackup(b.file).txns.length === 1)).toBe(true);
    s3.setPassword(null);
    expect(new Store(data, dir).needsPassword()).toBe(false);
    expect(fs.readFileSync(s3.file, 'utf8')).toContain('Testmarkt');
    expect(new Store(data, dir).load()?.txns).toHaveLength(1);
  });
});
