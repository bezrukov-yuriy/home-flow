/**
 * Ошибки внешних сервисов: общие для приложения тексты.
 * Чистая логика без DOM, хранилища и таймеров.
 */
import type { ServiceError } from './types';

/** Текст ошибки «нет сети» — общий для авторизации и синхронизации. */
export const NO_NETWORK_MESSAGE = 'Нет соединения с сервером';

/** Текст ошибки сервиса: нет сети — общий текст, иначе запасной текст вызывающего. */
export function serviceErrorMessage(error: ServiceError, fallback: string): string {
  return error.network ? NO_NETWORK_MESSAGE : fallback;
}
