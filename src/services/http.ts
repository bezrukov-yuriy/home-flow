/**
 * Общие правила запросов к локальному серверу (server/): JSON в запросе и ответе, заголовок
 * сессии, таймаут и перевод любой неудачи в ServiceError — результатом, а не исключением.
 * Сервисы (authService.ts, cloudConfigService.ts) ходят к серверу только через requestJson;
 * приложение работает с их интерфейсами и ничего не знает об адресах и заголовках.
 */
import type { ServiceError } from '../domain/types';

/**
 * Время ожидания ответа сервера: запрос, не получивший ответ за это время, прерывается
 * и считается сетевой ошибкой. Три минуты — с запасом на медленный путь через туннель;
 * сам сервер отвечает за доли секунды, а соединение, которое замерло, само не отвечает —
 * без предела статус «Синхронизация…» держался бы до перезагрузки.
 */
export const REQUEST_TIMEOUT_MS = 180_000;

/**
 * Оборачивает fetch таймаутом: ответ, не пришедший за timeoutMs, прерывает запрос, и вызывающий
 * получает ту же неудачу, что при отсутствии сети: приложение показывает «Нет соединения
 * с сервером» или «Нет сети» и предлагает повторить. Сигнал прерывания, переданный
 * в параметрах запроса, действует вместе с таймаутом.
 */
export function withRequestTimeout(baseFetch: typeof fetch, timeoutMs: number): typeof fetch {
  return async (input, init) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const outer = init?.signal;
    const onAbort = (): void => controller.abort();
    if (outer !== undefined && outer !== null) {
      if (outer.aborted) {
        controller.abort();
      } else {
        outer.addEventListener('abort', onAbort);
      }
    }
    try {
      return await baseFetch(input, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
      if (outer !== undefined && outer !== null) {
        outer.removeEventListener('abort', onAbort);
      }
    }
  };
}

/** Параметры одного запроса к API. */
export interface HttpRequest {
  /** Метод; по умолчанию GET. */
  readonly method?: string;
  /** Тело — JSON (объект уходит строкой); без тела запрос не имеет Content-Type. */
  readonly body?: unknown;
  /** Токен сессии — заголовок Authorization: Bearer; null или отсутствие — без заголовка. */
  readonly token?: string | null;
  /** Таймаут запроса в миллисекундах; без него запрос ждёт ответа, сколько угодно долго. */
  readonly timeoutMs?: number;
}

/** Успешный ответ: статус 2xx и разобранное тело (у 204 — null). */
export interface HttpSuccess<T> {
  readonly ok: true;
  readonly status: number;
  readonly body: T;
}

/** Неудача: ответ сервера с ошибкой (code и message из JSON тела) или сетевая ошибка (network). */
export interface HttpFailure {
  readonly ok: false;
  /** Статус ответа; null — ответа не было. */
  readonly status: number | null;
  readonly error: ServiceError;
}

export type HttpResult<T> = HttpSuccess<T> | HttpFailure;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Тело ответа: JSON, если он разбирается; иначе — текст; пустое тело — null. */
async function readBody(response: Response): Promise<unknown> {
  if (response.status === 204) {
    return null;
  }
  const text = await response.text();
  if (text === '') {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Ошибка сервера: код и текст из `{code, message}`; без них — код null и текст как есть. */
function responseError(body: unknown): ServiceError {
  if (isRecord(body) && typeof body['code'] === 'string') {
    const message = body['message'];
    return { code: body['code'], message: typeof message === 'string' ? message : null, network: false };
  }
  return { code: null, message: typeof body === 'string' && body !== '' ? body : null, network: false };
}

/**
 * Запрос к API: JSON-тело с Content-Type, токен сессии в заголовке, таймаут.
 * Успех (2xx) — ok со статусом и телом; ответ с ошибкой — ok: false с кодом и текстом сервера;
 * нет сети или таймаут — ok: false с network: true. Исключений через границу не проходит.
 * Тип тела отвечает вызывающий: данные приходят извне, и их проверяет он.
 */
export async function requestJson<T>(
  baseFetch: typeof fetch,
  url: string,
  request: HttpRequest = {},
): Promise<HttpResult<T>> {
  const fetchImpl = request.timeoutMs === undefined ? baseFetch : withRequestTimeout(baseFetch, request.timeoutMs);
  const headers: Record<string, string> = {};
  if (request.token) {
    headers['Authorization'] = `Bearer ${request.token}`;
  }
  const hasBody = request.body !== undefined;
  if (hasBody) {
    headers['Content-Type'] = 'application/json';
  }
  try {
    const response = await fetchImpl(url, {
      method: request.method ?? 'GET',
      headers,
      body: hasBody ? JSON.stringify(request.body) : undefined,
    });
    if (response.ok) {
      return { ok: true, status: response.status, body: (await readBody(response)) as T };
    }
    return { ok: false, status: response.status, error: responseError(await readBody(response)) };
  } catch (error) {
    return {
      ok: false,
      status: null,
      error: { code: null, message: error instanceof Error ? error.message : null, network: true },
    };
  }
}
