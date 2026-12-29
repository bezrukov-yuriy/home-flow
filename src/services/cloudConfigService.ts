/**
 * Сервис облачной конфигурации — граница между приложением и хранилищем JSON-конфига
 * пользователя на локальном сервере (server/routes/config.ts, таблица user_configs).
 *
 * Конфигурация та же, что в файле home-flow-ГГГГ-ММ-ДД.json (domain/config.ts). Приложение
 * работает только с интерфейсом CloudConfigService: реализация на requestJson (services/http.ts)
 * подключается в main.ts, в тестах её подменяют фейком. Неудача возвращается результатом,
 * а не исключением. Ответ 401 — токен сессии отвергнут — сервис сообщает через onUnauthorized.
 */
import type { AppConfig } from '../domain/config';
import type { ServiceError, ServiceFailure, ServiceSuccess } from '../domain/types';
import { REQUEST_TIMEOUT_MS, requestJson } from './http';
import type { HttpFailure } from './http';

/** Успешно прочитанная облачная конфигурация. */
export interface CloudConfigSuccess extends ServiceSuccess {
  /**
   * Конфигурация в том виде, в каком её вернул сервис, или null — записи у пользователя ещё нет.
   * Данные приходят извне: перед применением их проверяет readConfigValues (domain/config.ts).
   */
  readonly config: unknown;
  /** Момент последнего сохранения на сервере (ISO-строка) или null. */
  readonly updatedAt: string | null;
}

/** Результат чтения облачной конфигурации. */
export type CloudConfigResult = CloudConfigSuccess | ServiceFailure;

/** Успешно сохранённая облачная конфигурация. */
export interface CloudSaveSuccess extends ServiceSuccess {
  /** Версия облачной конфигурации — момент сохранения на сервере (ISO-строка); null — сервер не назвал его. */
  readonly updatedAt: string | null;
}

/** Сервис облачной конфигурации: одна запись у каждого пользователя. */
export interface CloudConfigService {
  /** Читает конфигурацию пользователя. */
  fetchUserConfig(userId: string): Promise<CloudConfigResult>;
  /** Сохраняет конфигурацию пользователя, заменяя прежнюю. */
  saveUserConfig(userId: string, config: AppConfig): Promise<CloudSaveSuccess | ServiceFailure>;
}

export interface HttpCloudConfigServiceOptions {
  /** fetch можно подменить — например, в тестах; по умолчанию стандартный fetch браузера. */
  readonly fetch?: typeof fetch;
  /** Адрес API — относительный `/api`: тот же origin, что у страницы. */
  readonly apiUrl?: string;
  /** Токен текущей сессии или null; читается в момент запроса. */
  readonly token: () => string | null;
  /** Сервер отверг токен (401): сессия недействительна — её убирает сервис авторизации. */
  readonly onUnauthorized: () => void;
  /** Таймаут запросов; по умолчанию REQUEST_TIMEOUT_MS. */
  readonly timeoutMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Создаёт сервис облачной конфигурации на локальном REST API. */
export function createHttpCloudConfigService(options: HttpCloudConfigServiceOptions): CloudConfigService {
  const fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const apiUrl = options.apiUrl ?? '/api';
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;

  function configUrl(userId: string): string {
    return `${apiUrl}/users/${encodeURIComponent(userId)}/config`;
  }

  /** Неудача ответа сервера; 401 — сессия отвергнута, о чём узнаёт сервис авторизации. */
  function failureOf(result: HttpFailure): ServiceError {
    if (result.status === 401) {
      options.onUnauthorized();
    }
    return result.error;
  }

  return {
    async fetchUserConfig(userId) {
      const result = await requestJson<unknown>(fetchImpl, configUrl(userId), { token: options.token(), timeoutMs });
      if (!result.ok) {
        return { ok: false, error: failureOf(result) };
      }
      const body = isRecord(result.body) ? result.body : {};
      const updatedAt = body['updatedAt'];
      return {
        ok: true,
        config: body['config'] ?? null,
        updatedAt: typeof updatedAt === 'string' ? updatedAt : null,
      };
    },

    async saveUserConfig(userId, config) {
      const result = await requestJson<unknown>(fetchImpl, configUrl(userId), {
        method: 'PUT',
        body: { config },
        token: options.token(),
        timeoutMs,
      });
      if (!result.ok) {
        return { ok: false, error: failureOf(result) };
      }
      const body = isRecord(result.body) ? result.body : {};
      const updatedAt = body['updatedAt'];
      return { ok: true, updatedAt: typeof updatedAt === 'string' ? updatedAt : null };
    },
  };
}
