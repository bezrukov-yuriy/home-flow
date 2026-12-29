/**
 * Настройки сервера: порт, адрес привязки и пути — из переменных окружения и аргументов
 * командной строки. Пути считаются от корня проекта (каталог над server/), а не от текущего
 * каталога запуска: сервер одинаково работает из любого места.
 */
import { join, resolve } from 'node:path';

/** Порт по умолчанию — тот же, что был у статического сервера: один адрес для страницы и API. */
export const DEFAULT_PORT = 4173;

/** Только этот компьютер (и туннель, который смотрит на него). */
const LOCAL_HOST = '127.0.0.1';

/** Все интерфейсы: `npm run serve -- --host` — для устройств в той же сети. */
const NETWORK_HOST = '0.0.0.0';

const DAY_MS = 86_400_000;

/** Ограничение попыток: на signup, login и recover. */
export interface RateLimitConfig {
  readonly max: number;
  readonly windowMs: number;
}

export interface ServerConfig {
  readonly port: number;
  readonly host: string;
  /** Каталог данных: база и outbox. */
  readonly dataDir: string;
  readonly databasePath: string;
  /** Каталог «писем» — ссылок восстановления. */
  readonly outboxDir: string;
  /** Каталог собранного приложения (статика). */
  readonly distDir: string;
  /** Срок сессии — 30 суток. */
  readonly sessionTtlMs: number;
  /** Срок ссылки восстановления — 1 час. */
  readonly recoveryTtlMs: number;
  readonly rateLimit: RateLimitConfig;
}

/** Корень проекта — каталог над server/: здесь лежат package.json, dist/ и data/. */
const PROJECT_ROOT = join(import.meta.dirname, '..');

/**
 * Читает настройки. Переменные окружения: PORT, HOST, DATA_DIR (относительный путь —
 * от корня проекта).
 * Аргумент `--host` привязывает сервер ко всем интерфейсам и важнее HOST.
 * Неверный PORT — ошибка с объяснением: молчаливо работать на другом порту нельзя.
 */
export function readServerConfig(
  env: Readonly<Record<string, string | undefined>>,
  argv: readonly string[],
): ServerConfig {
  const dataDir = env.DATA_DIR === undefined ? join(PROJECT_ROOT, 'data') : resolve(PROJECT_ROOT, env.DATA_DIR);
  return {
    port: readPort(env.PORT),
    host: readHost(env.HOST, argv),
    dataDir,
    databasePath: join(dataDir, 'home-flow.db'),
    outboxDir: join(dataDir, 'outbox'),
    distDir: join(PROJECT_ROOT, 'dist'),
    sessionTtlMs: 30 * DAY_MS,
    recoveryTtlMs: DAY_MS / 24,
    rateLimit: { max: 10, windowMs: 60_000 },
  };
}

function readPort(value: string | undefined): number {
  if (value === undefined || value.trim() === '') {
    return DEFAULT_PORT;
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`Некорректный PORT «${value}»: ожидается число от 1 до 65535`);
  }
  return port;
}

function readHost(envHost: string | undefined, argv: readonly string[]): string {
  if (argv.includes('--host')) {
    return NETWORK_HOST;
  }
  const host = envHost?.trim();
  return host === undefined || host === '' ? LOCAL_HOST : host;
}
