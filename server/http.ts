/**
 * Общие правила HTTP API: коды ошибок, их статусы и тексты; чтение токена сессии из заголовка;
 * проверка адреса возврата (защита от открытого редиректа); разбор тела запроса по типам
 * во время выполнения — из express.json приходит unknown.
 *
 * Ошибка API всегда одного вида: { "code": "<код>", "message": "<текст>" }. Коды
 * invalid_credentials, user_already_exists, weak_password, email_address_invalid и
 * over_request_rate_limit совпадают с кодами прежнего облачного сервиса: приложение
 * переводит их на русский язык (domain/auth.ts), не глядя на текст.
 */
import type { Request, Response } from 'express';
import { MIN_PASSWORD_LENGTH } from './passwords.ts';

export type ApiErrorCode =
  | 'invalid_json'
  | 'invalid_body'
  | 'bad_request'
  | 'payload_too_large'
  | 'not_found'
  | 'internal'
  | 'email_address_invalid'
  | 'weak_password'
  | 'user_already_exists'
  | 'over_request_rate_limit'
  | 'invalid_credentials'
  | 'invalid_token'
  | 'invalid_redirect_to'
  | 'forbidden'
  | 'local_only';

interface ApiErrorSpec {
  readonly status: number;
  readonly message: string;
}

const SPECS: Readonly<Record<ApiErrorCode, ApiErrorSpec>> = {
  email_address_invalid: { status: 400, message: 'Unable to validate email address' },
  weak_password: { status: 422, message: `Password should be at least ${MIN_PASSWORD_LENGTH} characters` },
  user_already_exists: { status: 409, message: 'User already registered' },
  over_request_rate_limit: { status: 429, message: 'Too many requests' },
  invalid_credentials: { status: 400, message: 'Invalid login credentials' },
  invalid_token: { status: 401, message: 'Invalid or expired session token' },
  invalid_redirect_to: { status: 400, message: 'Redirect URL is not allowed' },
  forbidden: { status: 403, message: 'Access to the resource is forbidden' },
  local_only: { status: 403, message: 'Available only on the computer the server runs on' },
  invalid_json: { status: 400, message: 'Request body is not valid JSON' },
  invalid_body: { status: 400, message: 'Request body is invalid' },
  bad_request: { status: 400, message: 'Bad request' },
  payload_too_large: { status: 413, message: 'Request body is too large' },
  not_found: { status: 404, message: 'Resource not found' },
  internal: { status: 500, message: 'Internal server error' },
};

/** Ошибка API: обработчик бросает её, единый обработчик ошибок превращает в ответ. */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  /** Секунды до конца ограничения попыток — заголовок Retry-After; null — заголовка нет. */
  readonly retryAfterSeconds: number | null;

  constructor(code: ApiErrorCode, retryAfterSeconds: number | null = null) {
    super(SPECS[code].message);
    this.name = 'ApiError';
    this.code = code;
    this.status = SPECS[code].status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** Ответ с ошибкой: JSON с кодом и текстом, при ограничении попыток — ещё и Retry-After. */
export function sendApiError(res: Response, error: ApiError): void {
  if (error.retryAfterSeconds !== null) {
    res.setHeader('Retry-After', String(error.retryAfterSeconds));
  }
  res.status(error.status).json({ code: error.code, message: error.message });
}

/** Часть запроса, нужная для чтения заголовков — подходит запросу с любыми параметрами маршрута. */
type RequestWithHeaders = Pick<Request, 'headers'>;

/** Токен из заголовка `Authorization: Bearer <token>`; иначе null. */
export function readBearerToken(req: RequestWithHeaders): string | null {
  const header = req.headers.authorization;
  if (header === undefined) {
    return null;
  }
  const match = /^Bearer (\S+)$/.exec(header);
  const token = match?.[1];
  return token === undefined ? null : token;
}

/** Хост, по которому клиент пришёл к серверу — только адрес, с портом, в нижнем регистре. */
const LOCAL_HOST_PATTERN = /^(?:localhost|127\.0\.0\.1|\[::1\]|::1|0\.0\.0\.0)(?::\d+)?$/;

/**
 * Общий хелпер чтения хоста запроса: Host, а за локальным туннелем или прокси —
 * X-Forwarded-Host (туннель обращается к серверу как к localhost и передаёт внешнее имя
 * этим заголовком). Когда сервер открыт напрямую, X-Forwarded-Host не доверяют: его
 * подставляет сам клиент. Возвращает { host, proto } — proto берётся из X-Forwarded-Proto,
 * а без него — https если host взят из X-Forwarded-Host, иначе http.
 */
function readRequestHostInfo(req: RequestWithHeaders): { host: string | null; proto: string } {
  const host = req.headers.host?.trim().toLowerCase() ?? null;
  const forwardedHeader = req.headers['x-forwarded-host'];
  const forwarded =
    (typeof forwardedHeader === 'string' ? forwardedHeader.split(',')[0] : forwardedHeader?.[0])?.trim().toLowerCase() ??
    null;
  const isLocal = host === null || LOCAL_HOST_PATTERN.test(host);
  const effectiveHost = forwarded !== null && isLocal ? forwarded : host;
  const xForwardedProto = req.headers['x-forwarded-proto'];
  const forwardedProto = typeof xForwardedProto === 'string' ? xForwardedProto.trim().toLowerCase() : null;
  const proto = forwardedProto ?? (forwarded !== null && isLocal ? 'https' : 'http');
  return { host: effectiveHost, proto };
}

/**
 * Хост запроса: Host, а за локальным туннелем или прокси — X-Forwarded-Host (туннель
 * обращается к серверу как к localhost и передаёт внешнее имя этим заголовком).
 * Когда сервер открыт напрямую, X-Forwarded-Host не доверяют: его подставляет сам клиент.
 */
export function readRequestHost(req: RequestWithHeaders): string | null {
  return readRequestHostInfo(req).host;
}

/**
 * Публичный origin сервера, каким его увидел клиент: `${proto}://${host}`, где host —
 * то же, что возвращает readRequestHost; proto — первое значение заголовка
 * X-Forwarded-Proto в нижнем регистре, а без него — https, если хост взят из
 * X-Forwarded-Host (за туннелем), иначе http.
 */
export function readRequestOrigin(req: RequestWithHeaders): string | null {
  const info = readRequestHostInfo(req);
  if (info.host === null) {
    return null;
  }
  return `${info.proto}://${info.host}`;
}

/**
 * Адрес, по которому ссылка восстановления возвращает в приложение. Годится только http(s)-адрес
 * с тем же host, что у запроса (браузер прислал Host, совпадающий с адресом страницы).
 * null — адрес не принят.
 */
export function parseRedirectTarget(
  value: unknown,
  requestHost: string | null,
): URL | null {
  if (typeof value !== 'string' || value === '' || requestHost === null) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    // Не адрес — не принимается.
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return null;
  }
  if (url.username !== '' || url.password !== '') {
    return null;
  }
  const host = url.host.toLowerCase();
  return host === requestHost ? url : null;
}

/** Тело запроса как объект: не объект (нет тела, массив, строка) — пустой объект. */
export function readObject(value: unknown): Readonly<Record<string, unknown>> {
  return isJsonObject(value) ? value : {};
}

/** Строковое поле тела; null — поле не строка. */
export function readString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/** Объект JSON (не null, не массив) — годится для конфигурации. */
export function isJsonObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Нормализованный адрес email: без пробелов по краям, в нижнем регистре. */
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** Вид адреса email — то же правило, что и в приложении (domain/auth.ts). */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(value: string): boolean {
  return value.length <= 254 && EMAIL_PATTERN.test(value);
}
