/**
 * Приложение Express — один сервер для страницы и API на порту 4173.
 *
 * Порядок: JSON-тела до 1 МБ → маршруты
 * (страница «почтового ящика» /api/outbox — только с этого компьютера; маршруты авторизации
 * и конфигурации; неизвестный адрес — 404 JSON) → статика dist/
 * (нет сборки — 503 с подсказкой) → 404 текстом → единый обработчик ошибок: JSON для /api,
 * текст для остального, стек — только в журнал. Зависимости передаются извне, поэтому тесты
 * поднимают приложение с временной базой и сборкой, а вход (index.ts) — с настоящими.
 */
import express from 'express';
import type { Express, NextFunction, Request, Response } from 'express';
import { existsSync } from 'node:fs';
import type { Database } from './db.ts';
import { ApiError, sendApiError } from './http.ts';
import type { ApiErrorCode } from './http.ts';
import { createMailbox } from './mailbox.ts';
import { createOutboxPage } from './outbox.ts';
import { createRateLimiter } from './rateLimit.ts';
import { createAuthRouter } from './routes/auth.ts';
import { createConfigRouter } from './routes/config.ts';

/** Предел тела JSON-запроса. */
export const BODY_LIMIT = '1mb';

/** Ответ на любую страницу без сборки: приложение не собрано. */
export const NO_BUILD_MESSAGE = 'Собранное приложение не найдено: выполните `npm run build` и перезапустите сервер.';

const NOT_FOUND_TEXT = 'Не найдено';

export interface AppDependencies {
  readonly db: Database;
  /** Каталог собранного приложения (статика); может не существовать. */
  readonly distDir: string;
  /** Каталог «писем» — ссылок восстановления. */
  readonly outboxDir: string;
  readonly sessionTtlMs: number;
  readonly recoveryTtlMs: number;
  /** Лимит попыток для signup, login и recover: на адрес и email. */
  readonly rateLimit: { readonly max: number; readonly windowMs: number };
  /** Часы приложения; по умолчанию системные. */
  readonly now?: () => Date;
  /** Строка в журнал (ссылка восстановления); по умолчанию console.log. */
  readonly log?: (message: string) => void;
  /** Необработанная ошибка в журнал; по умолчанию console.error. */
  readonly logError?: (error: unknown) => void;
}

/** Свойство неизвестного значения по имени: у ошибки между ними ищутся type и status. */
function propertyOf(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null && name in value ? (value as Record<string, unknown>)[name] : undefined;
}

/**
 * Код для ошибки, которую не бросали как ApiError. Ошибки разбора тела (express.json)
 * узнаются по паре type + status: тело больше предела — 413, иначе — неверный JSON.
 * Прочий ответ 4xx (например, неисправный параметр адреса) — 400; всё остальное — сбой сервера.
 */
function failureCodeOf(err: unknown): ApiErrorCode {
  const type = propertyOf(err, 'type');
  const status = propertyOf(err, 'status');
  if (typeof type === 'string' && typeof status === 'number') {
    return status === 413 ? 'payload_too_large' : 'invalid_json';
  }
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return 'bad_request';
  }
  return 'internal';
}

/** Создаёт приложение: зависимости — база, пути, сроки и журналы. */
export function createApp(deps: AppDependencies): Express {
  const now = deps.now ?? ((): Date => new Date());
  const logError = deps.logError ?? ((error: unknown): void => console.error(error));
  const limiter = createRateLimiter({
    max: deps.rateLimit.max,
    windowMs: deps.rateLimit.windowMs,
    now: () => now().getTime(),
  });
  const auth = createAuthRouter({
    db: deps.db,
    mailbox: createMailbox(deps.outboxDir, deps.log),
    limiter,
    now,
    sessionTtlMs: deps.sessionTtlMs,
    recoveryTtlMs: deps.recoveryTtlMs,
  });

  const api = express.Router();
  // Адрес под /api service worker приложения не кэширует — токены в странице не попадут в его кэш.
  api.get('/outbox', createOutboxPage({ outboxDir: deps.outboxDir, recoveryTtlMs: deps.recoveryTtlMs, now }));
  api.use('/auth', auth);
  api.use(createConfigRouter({ db: deps.db, now }));
  api.use((_req: Request, res: Response) => {
    sendApiError(res, new ApiError('not_found'));
  });

  const app = express();
  app.disable('x-powered-by');
  app.use('/api', express.json({ limit: BODY_LIMIT }), api);
  if (existsSync(deps.distDir)) {
    app.use(express.static(deps.distDir));
  } else {
    app.use((_req: Request, res: Response) => {
      res.status(503).type('text/plain').send(NO_BUILD_MESSAGE);
    });
  }
  app.use((_req: Request, res: Response) => {
    res.status(404).type('text/plain').send(NOT_FOUND_TEXT);
  });

  /** Единый обработчик ошибок: ответ в виде ответа API или коротким текстом. */
  function onError(err: unknown, req: Request, res: Response, next: NextFunction): void {
    if (res.headersSent) {
      next(err);
      return;
    }
    const error = err instanceof ApiError ? err : new ApiError(failureCodeOf(err));
    if (!(err instanceof ApiError)) {
      logError(err);
    }
    if (req.path === '/api' || req.path.startsWith('/api/')) {
      sendApiError(res, error);
      return;
    }
    res.status(error.status).type('text/plain').send(error.message);
  }
  app.use(onError);

  return app;
}
