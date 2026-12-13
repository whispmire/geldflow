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
  db.txns.push(newTxn({ date: '2026-03-02', amount: -1234, payee: 'Testmarkt', memo: '', category: 'food', owner: 'danylo', account: 'cash', source: 'manual' } as any));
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
});
