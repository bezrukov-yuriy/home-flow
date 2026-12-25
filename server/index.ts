/**
 * Вход сервера: читает настройки (config.ts), открывает базу (db.ts), поднимает приложение
 * (app.ts) и слушает порт. Ctrl+C и SIGTERM закрывают HTTP-сервер и базу. Адреса запросов
 * не журналируются: в адресе ссылки восстановления — токен; в журнал идут старт, ошибки
 * и сама ссылка (mailbox.ts).
 */
import { existsSync, mkdirSync } from 'node:fs';
import { createApp, NO_BUILD_MESSAGE } from './app.ts';
import { readServerConfig } from './config.ts';
import type { ServerConfig } from './config.ts';
import { openDatabase } from './db.ts';
import { isLocalHostName } from './outbox.ts';

/** Очистка просроченных сессий и токенов восстановления: при запуске и раз в час. */
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

/** Сколько ждать закрытия соединений при остановке, прежде чем прервать их. */
const SHUTDOWN_GRACE_MS = 5000;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Код ошибки Node (например, EADDRINUSE), если он есть. */
function codeOf(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
}

/** Хост в напечатанном адресе: для всех интерфейсов — localhost этого компьютера; IPv6 — в скобках. */
function displayHost(config: ServerConfig): string {
  if (config.host === '0.0.0.0') {
    return 'localhost';
  }
  return config.host.includes(':') ? `[${config.host}]` : config.host;
}

/** Адрес, который печатается при старте. */
function displayUrl(config: ServerConfig): string {
  return `http://${displayHost(config)}:${config.port}`;
}

function main(): void {
  let config: ServerConfig;
  try {
    config = readServerConfig(process.env, process.argv.slice(2));
  } catch (error) {
    console.error(messageOf(error));
    process.exitCode = 1;
    return;
  }

  if (!existsSync(config.distDir)) {
    console.warn(`${NO_BUILD_MESSAGE} (ожидался каталог ${config.distDir})`);
  }
  mkdirSync(config.dataDir, { recursive: true });
  const db = openDatabase(config.databasePath);
  const now = (): Date => new Date();

  db.deleteExpired(now().toISOString());
  const cleanup = setInterval(() => {
    db.deleteExpired(now().toISOString());
  }, CLEANUP_INTERVAL_MS);
  cleanup.unref();

  const app = createApp({
    db,
    distDir: config.distDir,
    outboxDir: config.outboxDir,
    sessionTtlMs: config.sessionTtlMs,
    recoveryTtlMs: config.recoveryTtlMs,
    rateLimit: config.rateLimit,
    now,
  });
  const server = app.listen(config.port, config.host);
  // Сообщение о старте — только когда сервер действительно слушает: ошибка порта приходит отдельно.
  server.on('listening', () => {
    console.log(`Сервер «Режим дня»: ${displayUrl(config)}/`);
    if (config.host === '0.0.0.0') {
      console.log('Доступ из локальной сети: по адресу этого компьютера в сети (для доступа извне используйте туннель).');
    }
    console.log(`Данные: ${config.dataDir} (база home-flow.db, ссылки восстановления — в outbox/)`);
    // Страница «почтового ящика» открывается только по локальному имени: сервер, привязанный
    // к адресу в сети, на неё не отвечает — тогда адрес и не печатается.
    if (isLocalHostName(displayHost(config))) {
      console.log(`Ссылки восстановления пароля (только с этого компьютера): ${displayUrl(config)}/api/outbox`);
    }
  });

  let closing = false;

  /** Остановка: HTTP-сервер дожидается соединений (с пределом), затем закрывается база. */
  function shutdown(): void {
    if (closing) {
      process.exit(130);
      return;
    }
    closing = true;
    clearInterval(cleanup);
    server.close(() => {
      db.close();
      console.log('Сервер остановлен.');
    });
    server.closeIdleConnections();
    setTimeout(() => server.closeAllConnections(), SHUTDOWN_GRACE_MS).unref();
  }

  server.on('error', (error: unknown) => {
    if (codeOf(error) === 'EADDRINUSE') {
      console.error(
        `Порт ${config.port} занят: уже работает другой сервер. Остановите его или запустите этот с другим PORT.`,
      );
    } else {
      console.error('Ошибка сервера:', error);
    }
    clearInterval(cleanup);
    db.close();
    process.exitCode = 1;
  });

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main();
