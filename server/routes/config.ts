/**
 * Маршруты /api/users/:id/config: чтение и запись конфигурации пользователя.
 * Конфигурация — JSON-объект, какой собирает приложение (domain/config.ts); сервер хранит
 * его как текст и не разбирает. Доступ — только к своей конфигурации: id в адресе обязан
 * совпадать с владельцем сессии, иначе 403.
 */
import { Router } from 'express';
import type { Request, RequestHandler } from 'express';
import type { Database } from '../db.ts';
import { ApiError, isJsonObject, readObject } from '../http.ts';
import { authenticate } from './auth.ts';

export interface ConfigRouteDependencies {
  readonly db: Database;
  /** Часы сервера: момент сохранения. */
  readonly now: () => Date;
}

/** Параметры маршрута: id пользователя из адреса. */
interface UserParams {
  readonly id: string;
}

export function createConfigRouter(deps: ConfigRouteDependencies): Router {
  const { db } = deps;
  const router = Router();

  /** Сессия запроса, если пользователь в ней — тот, что в адресе; иначе 401 или 403. */
  function ownSession(req: Request<UserParams>): string {
    const auth = authenticate(db, req, deps.now().toISOString());
    if (req.params.id !== auth.userId) {
      throw new ApiError('forbidden');
    }
    return auth.userId;
  }

  const read: RequestHandler<UserParams> = (req, res) => {
    const userId = ownSession(req);
    const record = db.findConfig(userId);
    const config: unknown = record === null ? null : JSON.parse(record.config);
    res.status(200).json({ config, updatedAt: record === null ? null : record.updatedAt });
  };

  const save: RequestHandler<UserParams> = (req, res) => {
    const userId = ownSession(req);
    const config = readObject(req.body)['config'];
    if (!isJsonObject(config)) {
      throw new ApiError('invalid_body');
    }
    const updatedAt = deps.now().toISOString();
    db.upsertConfig(userId, JSON.stringify(config), updatedAt);
    res.status(200).json({ updatedAt });
  };

  router.get('/users/:id/config', read);
  router.put('/users/:id/config', save);
  return router;
}
