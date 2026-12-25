/**
 * База данных: встроенный модуль node:sqlite, файл data/home-flow.db (или :memory: в тестах).
 *
 * Открытие базы задаёт режим WAL, внешние ключи и схему; подготовленные инструкции
 * создаются один раз и переиспользуются. Все функции синхронны — node:sqlite работает
 * без промисов, а запросы к локальной базе занимают доли миллисекунды. Время хранится
 * ISO-строками UTC: они сравниваются и сортируются как текст.
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { StatementSync } from 'node:sqlite';

/** Пользователь аккаунта. */
export interface UserRecord {
  readonly id: string;
  readonly email: string;
  /** Строка хэша пароля (passwords.ts). */
  readonly passwordHash: string;
  /** Момент создания и последнего изменения — ISO-строки UTC. */
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Новый пользователь для вставки. */
export type NewUser = UserRecord;

/** Сессия: токен хранится хэшем. */
export interface SessionRecord {
  readonly tokenHash: string;
  readonly userId: string;
  /** Момент истечения — ISO-строка UTC. */
  readonly expiresAt: string;
}

/** Токен восстановления пароля: тоже только хэшем. */
export interface RecoveryRecord {
  readonly userId: string;
  readonly expiresAt: string;
}

/** Конфигурация пользователя — JSON текстом. */
export interface ConfigRecord {
  readonly config: string;
  readonly updatedAt: string;
}

/** Доступ к данным: пользователи, сессии, токены восстановления, конфигурации. */
export interface Database {
  findUserById(id: string): UserRecord | null;
  findUserByEmail(email: string): UserRecord | null;
  /** Добавляет пользователя; повторный email нарушает уникальность — исключение SQLite. */
  insertUser(user: NewUser): void;
  updatePassword(id: string, passwordHash: string, updatedAt: string): void;

  insertSession(tokenHash: string, userId: string, createdAt: string, expiresAt: string): void;
  findSession(tokenHash: string): SessionRecord | null;
  updateSessionExpiry(tokenHash: string, expiresAt: string): void;
  deleteSession(tokenHash: string): void;
  /** Отзывает все сессии пользователя, кроме keepTokenHash; возвращает число отозванных. */
  deleteOtherSessions(userId: string, keepTokenHash: string): number;

  insertRecoveryToken(tokenHash: string, userId: string, expiresAt: string): void;
  findRecoveryToken(tokenHash: string): RecoveryRecord | null;
  /** Удаляет токен; true — токен был. */
  deleteRecoveryToken(tokenHash: string): boolean;
  /** Удаляет все токены восстановления пользователя; возвращает число удалённых. */
  deleteRecoveryTokens(userId: string): number;

  /** Конфигурация пользователя или null — записи ещё нет. */
  findConfig(userId: string): ConfigRecord | null;
  /** Записывает конфигурацию, заменяя прежнюю. */
  upsertConfig(userId: string, config: string, updatedAt: string): void;

  /** Удаляет сессии и токены восстановления, у которых прошло время. */
  deleteExpired(now: string): void;

  /** Закрывает базу; повторный вызов ничего не делает. */
  close(): void;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS recovery_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS user_configs (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  config TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
`;

/** Строка SELECT: имя столбца → значение SQLite. */
type Row = Exclude<ReturnType<StatementSync['get']>, undefined>;

/** Результат инструкции изменения: число затронутых строк. */
interface RunResult {
  readonly changes: number | bigint;
}

/**
 * Строка SELECT с явным списком столбцов превращается в запись таблицы: все столбцы — TEXT,
 * поэтому каждое значение обязано быть строкой. null — строки нет.
 */
function textRow(row: Row | undefined): Record<string, string> | null {
  if (row === undefined) {
    return null;
  }
  const record: Record<string, string> = {};
  for (const [name, value] of Object.entries(row)) {
    if (typeof value !== 'string') {
      throw new Error(`столбец ${name} ожидался текстом, получено ${typeof value}`);
    }
    record[name] = value;
  }
  return record;
}

/** Столбец строки: запрос выбирает его явно, отсутствие — ошибка в тексте запроса. */
function column(record: Record<string, string>, name: string): string {
  const value = record[name];
  if (value === undefined) {
    throw new Error(`в строке нет столбца ${name}`);
  }
  return value;
}

function userOf(row: Row | undefined): UserRecord | null {
  const record = textRow(row);
  if (record === null) {
    return null;
  }
  return {
    id: column(record, 'id'),
    email: column(record, 'email'),
    passwordHash: column(record, 'password_hash'),
    createdAt: column(record, 'created_at'),
    updatedAt: column(record, 'updated_at'),
  };
}

function sessionOf(row: Row | undefined): SessionRecord | null {
  const record = textRow(row);
  if (record === null) {
    return null;
  }
  return {
    tokenHash: column(record, 'token_hash'),
    userId: column(record, 'user_id'),
    expiresAt: column(record, 'expires_at'),
  };
}

function recoveryOf(row: Row | undefined): RecoveryRecord | null {
  const record = textRow(row);
  if (record === null) {
    return null;
  }
  return { userId: column(record, 'user_id'), expiresAt: column(record, 'expires_at') };
}

function configOf(row: Row | undefined): ConfigRecord | null {
  const record = textRow(row);
  if (record === null) {
    return null;
  }
  return { config: column(record, 'config'), updatedAt: column(record, 'updated_at') };
}

/** Открывает базу: каталог файла создаётся, схема и подготовленные инструкции — один раз. */
export function openDatabase(path: string): Database {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }
  const sqlite = new DatabaseSync(path);
  sqlite.exec('PRAGMA journal_mode = WAL;');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec('PRAGMA busy_timeout = 5000;');
  sqlite.exec(SCHEMA);

  const statements = {
    insertUser: sqlite.prepare(
      'INSERT INTO users (id, email, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    ),
    findUserById: sqlite.prepare('SELECT id, email, password_hash, created_at, updated_at FROM users WHERE id = ?'),
    findUserByEmail: sqlite.prepare('SELECT id, email, password_hash, created_at, updated_at FROM users WHERE email = ?'),
    updatePassword: sqlite.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?'),

    insertSession: sqlite.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'),
    findSession: sqlite.prepare('SELECT token_hash, user_id, expires_at FROM sessions WHERE token_hash = ?'),
    updateSessionExpiry: sqlite.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?'),
    deleteSession: sqlite.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    deleteOtherSessions: sqlite.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?'),

    insertRecoveryToken: sqlite.prepare('INSERT INTO recovery_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)'),
    findRecoveryToken: sqlite.prepare('SELECT user_id, expires_at FROM recovery_tokens WHERE token_hash = ?'),
    deleteRecoveryToken: sqlite.prepare('DELETE FROM recovery_tokens WHERE token_hash = ?'),
    deleteRecoveryTokens: sqlite.prepare('DELETE FROM recovery_tokens WHERE user_id = ?'),

    findConfig: sqlite.prepare('SELECT config, updated_at FROM user_configs WHERE user_id = ?'),
    upsertConfig: sqlite.prepare(
      'INSERT INTO user_configs (user_id, config, updated_at) VALUES (?, ?, ?) ' +
        'ON CONFLICT(user_id) DO UPDATE SET config = excluded.config, updated_at = excluded.updated_at',
    ),

    deleteExpiredSessions: sqlite.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
    deleteExpiredRecoveryTokens: sqlite.prepare('DELETE FROM recovery_tokens WHERE expires_at <= ?'),
  };
  const affected = (result: RunResult): number => Number(result.changes);
  let closed = false;

  return {
    findUserById(id) {
      return userOf(statements.findUserById.get(id));
    },
    findUserByEmail(email) {
      return userOf(statements.findUserByEmail.get(email));
    },
    insertUser(user) {
      statements.insertUser.run(user.id, user.email, user.passwordHash, user.createdAt, user.updatedAt);
    },
    updatePassword(id, passwordHash, updatedAt) {
      statements.updatePassword.run(passwordHash, updatedAt, id);
    },

    insertSession(tokenHash, userId, createdAt, expiresAt) {
      statements.insertSession.run(tokenHash, userId, createdAt, expiresAt);
    },
    findSession(tokenHash) {
      return sessionOf(statements.findSession.get(tokenHash));
    },
    updateSessionExpiry(tokenHash, expiresAt) {
      statements.updateSessionExpiry.run(expiresAt, tokenHash);
    },
    deleteSession(tokenHash) {
      statements.deleteSession.run(tokenHash);
    },
    deleteOtherSessions(userId, keepTokenHash) {
      return affected(statements.deleteOtherSessions.run(userId, keepTokenHash));
    },

    insertRecoveryToken(tokenHash, userId, expiresAt) {
      statements.insertRecoveryToken.run(tokenHash, userId, expiresAt);
    },
    findRecoveryToken(tokenHash) {
      return recoveryOf(statements.findRecoveryToken.get(tokenHash));
    },
    deleteRecoveryToken(tokenHash) {
      return affected(statements.deleteRecoveryToken.run(tokenHash)) > 0;
    },
    deleteRecoveryTokens(userId) {
      return affected(statements.deleteRecoveryTokens.run(userId));
    },

    findConfig(userId) {
      return configOf(statements.findConfig.get(userId));
    },
    upsertConfig(userId, config, updatedAt) {
      statements.upsertConfig.run(userId, config, updatedAt);
    },

    deleteExpired(now) {
      statements.deleteExpiredSessions.run(now);
      statements.deleteExpiredRecoveryTokens.run(now);
    },

    close() {
      if (closed) {
        return;
      }
      closed = true;
      sqlite.close();
    },
  };
}
