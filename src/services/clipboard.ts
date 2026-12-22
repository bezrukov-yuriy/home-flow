import type { ServiceError, ServiceFailure, ServiceSuccess } from '../domain/types';

/** Буфер обмена устройства: то, что пользователь вставит в другое приложение. */
export interface ClipboardWriter {
  /** Записывает текст в буфер обмена. Неудача возвращается результатом, а не исключением. */
  writeText(text: string): Promise<ServiceSuccess | ServiceFailure>;
}

/** То, что нужно от окна браузера для записи в буфер обмена. */
interface ClipboardHost {
  /** Clipboard API окна; его нет на странице без защиты — открытой файлом или не по HTTPS. */
  readonly clipboard?: { writeText(text: string): Promise<void> };
}

/** Код ошибки, когда у окна нет Clipboard API. */
const UNAVAILABLE_CODE = 'clipboard-unavailable';

/**
 * Переводит отказ браузера в ServiceError: код — имя ошибки (NotAllowedError, если браузер
 * не дал доступа к буферу), текст — сообщение браузера. Это не сетевая ошибка.
 */
function toServiceError(error: unknown): ServiceError {
  if (typeof error === 'object' && error !== null && 'name' in error && typeof error.name === 'string') {
    const message = 'message' in error && typeof error.message === 'string' ? error.message : null;
    return { code: error.name === '' ? null : error.name, message, network: false };
  }
  return { code: null, message: null, network: false };
}

/**
 * Создаёт запись в буфер обмена из Clipboard API браузера (navigator.clipboard):
 * запись требует защищённой страницы и разрешена по действию пользователя — клику.
 */
export function createSystemClipboard(getHost: () => ClipboardHost = () => navigator): ClipboardWriter {
  return {
    async writeText(text) {
      const clipboard = getHost().clipboard;
      if (clipboard === undefined) {
        return { ok: false, error: { code: UNAVAILABLE_CODE, message: null, network: false } };
      }
      try {
        await clipboard.writeText(text);
      }
      catch (error) {
        return { ok: false, error: toServiceError(error) };
      }
      return { ok: true };
    },
  };
}
