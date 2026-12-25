// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from './db.ts';
import type { Database } from './db.ts';

const T0 = '2026-12-25T12:00:00.000Z';
const T1 = '2026-12-25T13:00:00.000Z';
const T2 = '2026-12-25T14:00:00.000Z';

const open: Database[] = [];

/** Открывает базу и закрывает её после теста. */
function database(path = ':memory:'): Database {
  const db = openDatabase(path);
  open.push(db);
  return db;
}

afterEach(() => {
  for (const db of open.splice(0)) {
    db.close();
  }
});

describe('openDatabase', () => {
  it('users: insert, find by email and id, change the password', () => {
    const db = database();

    expect(db.findUserByEmail('alice@example.test')).toBeNull();
    expect(db.findUserById('user-alice')).toBeNull();

    db.insertUser({
      id: 'user-alice',
      email: 'alice@example.test',
      passwordHash: 'scrypt$16384$8$1$salt$hash',
      createdAt: T0,
      updatedAt: T0,
    });

    expect(db.findUserByEmail('alice@example.test')).toEqual({
      id: 'user-alice',
      email: 'alice@example.test',
      passwordHash: 'scrypt$16384$8$1$salt$hash',
      createdAt: T0,
      updatedAt: T0,
    });
    expect(db.findUserById('user-alice')).toEqual(db.findUserByEmail('alice@example.test'));
    // Адрес ищется точно: регистр и пробелы не прощаются — их убирает сервер до запроса.
    expect(db.findUserByEmail('Alice@example.test')).toBeNull();

    db.updatePassword('user-alice', 'scrypt$new', T1);
    const updated = db.findUserById('user-alice');
    expect(updated?.passwordHash).toBe('scrypt$new');
    expect(updated?.updatedAt).toBe(T1);
    expect(updated?.createdAt).toBe(T0);
  });

  it('the email is unique', () => {
    const db = database();
    const user = { id: 'user-alice', email: 'alice@example.test', passwordHash: 'h', createdAt: T0, updatedAt: T0 };
    db.insertUser(user);

    expect(() => db.insertUser({ ...user, id: 'user-other' })).toThrow(/UNIQUE constraint failed: users\.email/);
  });

  it('sessions: insert, find, extend, delete one and delete the others', () => {
    const db = database();
    db.insertUser({ id: 'user-alice', email: 'alice@example.test', passwordHash: 'h', createdAt: T0, updatedAt: T0 });

    db.insertSession('hash-a', 'user-alice', T0, T1);
    db.insertSession('hash-b', 'user-alice', T0, T1);

    expect(db.findSession('hash-a')).toEqual({ tokenHash: 'hash-a', userId: 'user-alice', expiresAt: T1 });
    expect(db.findSession('hash-missing')).toBeNull();

    db.updateSessionExpiry('hash-a', T2);
    expect(db.findSession('hash-a')?.expiresAt).toBe(T2);

    expect(db.deleteOtherSessions('user-alice', 'hash-a')).toBe(1);
    expect(db.findSession('hash-b')).toBeNull();
    expect(db.findSession('hash-a')).not.toBeNull();

    db.deleteSession('hash-a');
    expect(db.findSession('hash-a')).toBeNull();
  });

  it('recovery tokens: insert, find, delete one and delete all of the user', () => {
    const db = database();
    db.insertUser({ id: 'user-alice', email: 'alice@example.test', passwordHash: 'h', createdAt: T0, updatedAt: T0 });

    db.insertRecoveryToken('hash-a', 'user-alice', T1);
    db.insertRecoveryToken('hash-b', 'user-alice', T1);

    expect(db.findRecoveryToken('hash-a')).toEqual({ userId: 'user-alice', expiresAt: T1 });
    expect(db.findRecoveryToken('hash-missing')).toBeNull();

    expect(db.deleteRecoveryTokens('user-alice')).toBe(2);
    expect(db.findRecoveryToken('hash-a')).toBeNull();
    expect(db.findRecoveryToken('hash-b')).toBeNull();

    db.insertRecoveryToken('hash-c', 'user-alice', T1);
    expect(db.deleteRecoveryToken('hash-c')).toBe(true);
    expect(db.deleteRecoveryToken('hash-c')).toBe(false);
  });

  it('config: nothing yet, then the saved value, replaced by the next save', () => {
    const db = database();
    db.insertUser({ id: 'user-alice', email: 'alice@example.test', passwordHash: 'h', createdAt: T0, updatedAt: T0 });

    expect(db.findConfig('user-alice')).toBeNull();

    db.upsertConfig('user-alice', '{"a":1}', T1);
    expect(db.findConfig('user-alice')).toEqual({ config: '{"a":1}', updatedAt: T1 });

    db.upsertConfig('user-alice', '{"a":2}', T2);
    expect(db.findConfig('user-alice')).toEqual({ config: '{"a":2}', updatedAt: T2 });
    expect(db.findConfig('user-nobody')).toBeNull();
  });

  it('foreign keys are enforced: a session of an unknown user is rejected', () => {
    const db = database();

    expect(() => db.insertSession('hash-a', 'user-nobody', T0, T1)).toThrow(/FOREIGN KEY constraint failed/);
    expect(() => db.insertRecoveryToken('hash-a', 'user-nobody', T1)).toThrow(/FOREIGN KEY constraint failed/);
    expect(() => db.upsertConfig('user-nobody', '{}', T1)).toThrow(/FOREIGN KEY constraint failed/);
  });

  it('deleteExpired removes only sessions and tokens whose time has passed', () => {
    const db = database();
    db.insertUser({ id: 'user-alice', email: 'alice@example.test', passwordHash: 'h', createdAt: T0, updatedAt: T0 });
    db.insertSession('hash-old', 'user-alice', T0, T1);
    db.insertSession('hash-live', 'user-alice', T0, T2);
    db.insertRecoveryToken('hash-old', 'user-alice', T1);
    db.insertRecoveryToken('hash-live', 'user-alice', T2);

    db.deleteExpired(T1);

    expect(db.findSession('hash-old')).toBeNull();
    expect(db.findSession('hash-live')).not.toBeNull();
    expect(db.findRecoveryToken('hash-old')).toBeNull();
    expect(db.findRecoveryToken('hash-live')).not.toBeNull();
  });

  it('a database file keeps the data after reopening', () => {
    const dir = mkdtempSync(join(tmpdir(), 'home-flow-db-'));
    try {
      const path = join(dir, 'test.db');
      const first = openDatabase(path);
      first.insertUser({ id: 'user-alice', email: 'alice@example.test', passwordHash: 'h', createdAt: T0, updatedAt: T0 });
      first.insertSession('hash-a', 'user-alice', T0, T1);
      first.close();

      const second = openDatabase(path);
      open.push(second);

      expect(second.findUserById('user-alice')?.email).toBe('alice@example.test');
      expect(second.findSession('hash-a')).toEqual({ tokenHash: 'hash-a', userId: 'user-alice', expiresAt: T1 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
