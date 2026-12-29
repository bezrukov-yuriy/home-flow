/**
 * Ошибки внешних сервисов: общие для приложения тексты.
 * Чистая логика без DOM, хранилища и таймеров.
 */
import { NOT_API_RESPONSE_CODE } from './types';
import type { ServiceError } from './types';

/** Текст ошибки «нет сети» — общий для авторизации и синхронизации. */
export const NO_NETWORK_MESSAGE = 'Нет соединения с сервером';

/** Текст ошибки: сервер ответил страницей вместо JSON — туннель требует подтверждения перехода. */
export const NOT_API_RESPONSE_MESSAGE =
  'Сервер ответил страницей вместо данных: туннель требует подтверждения перехода. Откройте адрес туннеля, нажмите «Посетить» и обновите страницу.';

/** Текст ошибки сервиса: нет сети — общий текст, иначе запасной текст вызывающего. */
export function serviceErrorMessage(error: ServiceError, fallback: string): string {
  return error.network ? NO_NETWORK_MESSAGE : fallback;
}

/** Сервер недоступен: запрос не дошёл (нет сети), сервер ответил ошибкой (5xx) или страницей вместо JSON. */
export function isServerUnavailable(error: ServiceError): boolean {
  return error.network || (error.status ?? 0) >= 500 || error.code === NOT_API_RESPONSE_CODE;
}
