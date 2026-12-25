/**
 * Ссылка восстановления пароля. Сервер (server/routes/auth.ts) по ссылке из «письма»
 * возвращает пользователя в приложение с токеном сессии в якоре адреса:
 * `#recovery=<токен>&uid=<id>&email=<email>`. Якорь не уходит на сервер и не должен оставаться
 * в истории браузера, поэтому параметры читаются один раз при запуске, а якорь убирается
 * из адреса — путь и параметры страницы сохраняются.
 */

/** Параметры ссылки восстановления: всё, из чего собирается сессия. */
export interface RecoveryParameters {
  readonly token: string;
  readonly userId: string;
  readonly email: string;
}

/**
 * Читает параметры восстановления из якоря адреса (с «#» или без).
 * null — якорь не ссылка восстановления: параметра нет или он пуст.
 */
export function readRecoveryParameters(hash: string): RecoveryParameters | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const token = params.get('recovery');
  const userId = params.get('uid');
  const email = params.get('email');
  if (token === null || userId === null || email === null || token === '') {
    return null;
  }
  return { token, userId, email };
}

/** То, что нужно от окна браузера, чтобы прочитать якорь и убрать его из адреса. */
interface PageHost {
  readonly location: { readonly hash: string; readonly pathname: string; readonly search: string };
  readonly history: {
    readonly state: unknown;
    replaceState(state: unknown, unused: string, url?: string | URL | null): void;
  };
}

/**
 * Читает параметры восстановления из адреса окна и, если они есть, убирает якорь из адреса
 * записью поверх текущей записи истории (без новой записи и без перезагрузки).
 */
export function consumeRecoveryLink(host: PageHost): RecoveryParameters | null {
  const parameters = readRecoveryParameters(host.location.hash);
  if (parameters !== null) {
    try {
      host.history.replaceState(host.history.state, '', host.location.pathname + host.location.search);
    } catch {
      // Браузер не разрешил менять адрес (например, страница открыта файлом):
      // сессия из ссылки всё равно прочитана, якорь останется до ухода со страницы.
    }
  }
  return parameters;
}

/** Источник параметров восстановления страницы: отдаёт их один раз. */
export interface RecoveryLink {
  /** Параметры из адреса страницы или null — страница открыта не по ссылке восстановления. */
  take(): RecoveryParameters | null;
}

/** Создаёт чтение ссылки восстановления через окно браузера. */
export function createBrowserRecoveryLink(getHost: () => PageHost = () => window): RecoveryLink {
  return {
    take() {
      return consumeRecoveryLink(getHost());
    },
  };
}
