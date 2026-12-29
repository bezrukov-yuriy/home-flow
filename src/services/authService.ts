/**
 * Сервис авторизации — граница между приложением и локальным сервером (server/routes/auth.ts).
 *
 * Приложение работает только с интерфейсом AuthService: реализация на requestJson
 * (services/http.ts) подключается в main.ts, в тестах её подменяют фейком. Неудача
 * возвращается результатом с ошибкой ServiceError, а не исключением: приложение переводит
 * ошибку на русский язык (domain/auth.ts).
 *
 * Сессия — токен с сервера в localStorage (ключ задаёт main.ts): {token, expiresAt, user}.
 * Приложение читает её через getSession() без сети; срок продлевает сервер. Любой 401
 * от API — в том числе от запросов конфигурации, через invalidate() — удаляет сессию
 * и сообщает подписантам событие signed-out с reason 'rejected' («Выйти» — 'sign-out'):
 * отвергнутую сервером сессию приложение предлагает ввести заново, выход по кнопке — нет.
 *
 * Фоновая проверка сохранённой сессии повторяется каждые SESSION_CHECK_RETRY_MS, пока сервер
 * недоступен; повтор, на который сервер ответил успехом, сообщает о себе событием token-refreshed.
 * При первой недоступности (нет сети или 5xx) подписанты получают событие server-unavailable;
 * повторные неудачи событие не генерируют.
 */
import type { AuthEvent, AuthUser, ServiceError, ServiceFailure, ServiceSuccess } from '../domain/types';
import { REQUEST_TIMEOUT_MS, requestJson } from './http';
import type { HttpFailure } from './http';
import type { RecoveryParameters } from './recoveryLink';

/** Успешная регистрация. */
export interface SignUpSuccess extends ServiceSuccess {
  /**
   * true — аккаунт создан, но вход будет выполнен после подтверждения email. Локальному
   * серверу некуда отправлять письмо: регистрация всегда входит сразу (false).
   */
  readonly needsConfirmation: boolean;
}

/** Результат регистрации. */
export type SignUpResult = SignUpSuccess | ServiceFailure;

/** Результат входа, восстановления и смены пароля. */
export type AuthResult = ServiceSuccess | ServiceFailure;

/**
 * Пауза между автоматическими повторами фоновой проверки сессии, пока сервер недоступен.
 * Локальный сервер может быть выключен, когда открыта страница: проверка сохранённой сессии
 * повторяется, пока он не ответит, — и тогда выясняется, действует ли ещё вход.
 */
export const SESSION_CHECK_RETRY_MS = 30_000;

/** Сервис авторизации по email и паролю. */
export interface AuthService {
  /** Текущий пользователь или null, если вход не выполнен. */
  getSession(): Promise<AuthUser | null>;
  /** Подписывает на события входа, выхода, восстановления пароля и обновления токена; возвращает функцию отписки. */
  onAuthStateChange(listener: (event: AuthEvent) => void): () => void;
  /** Регистрирует пользователя и сразу входит в аккаунт. */
  signUp(email: string, password: string): Promise<SignUpResult>;
  /** Входит по email и паролю. */
  signIn(email: string, password: string): Promise<AuthResult>;
  /**
   * Выходит из аккаунта. Сервер недоступен — сессия всё равно убирается из браузера: «Выйти» —
   * решение пользователя, и автоматическое восстановление входа не должно его отменять.
   * Отозвать сессию на сервере в этом случае нельзя — она остаётся действовать до истечения.
   * Подписанты получают signed-out с reason 'sign-out'.
   */
  signOut(): Promise<void>;
  /**
   * Просит ссылку для сброса пароля. redirectTo — адрес страницы приложения, по которому
   * ссылка возвращает пользователя; сервер принимает его только с тем же host, что у запроса.
   */
  resetPasswordForEmail(email: string, redirectTo: string): Promise<AuthResult>;
  /** Ставит новый пароль — после перехода по ссылке восстановления (событие password-recovery). */
  updatePassword(newPassword: string): Promise<AuthResult>;
}

/** Хранилище сессии — то, что нужно от localStorage. */
export interface SessionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Сессия в хранилище. */
interface StoredSession {
  readonly token: string;
  /** Срок сессии (ISO-строка) или null — сервер ещё не назвал его: ссылка восстановления открыта без сети. */
  readonly expiresAt: string | null;
  readonly user: AuthUser;
}

export interface HttpAuthServiceOptions {
  /** fetch можно подменить — например, в тестах; по умолчанию стандартный fetch браузера. */
  readonly fetch?: typeof fetch;
  /** Хранилище сессии; по умолчанию localStorage (createBrowserSessionStorage). */
  readonly storage?: SessionStorage;
  /** Адрес API — относительный `/api`: тот же origin, что у страницы. */
  readonly apiUrl?: string;
  /** Ключ сессии в хранилище; задаёт main.ts. */
  readonly storageKey: string;
  /** Часы; по умолчанию системные. */
  readonly now?: () => Date;
  /** Таймаут запросов; по умолчанию REQUEST_TIMEOUT_MS. */
  readonly timeoutMs?: number;
  /** Параметры из адреса страницы (recoveryLink.ts): ссылка восстановления только что открыта. */
  readonly recovery?: RecoveryParameters | null;
}

/** Сервис авторизации с доступом к токену: им пользуется сервис конфигурации (cloudConfigService.ts). */
export interface HttpAuthService extends AuthService {
  /** Токен текущей сессии или null — сессии нет или она истекла. */
  token(): string | null;
  /**
   * Сервер отверг токен (401): сессия удаляется, подписанты получают signed-out с reason
   * 'rejected'. Без сессии ничего не происходит — повторные 401 не дают лишних событий.
   */
  invalidate(): void;
}

/**
 * Сервер недоступен: ответа не было (нет сети, таймаут) или сервер ответил сбоем — 5xx,
 * в том числе у прокси, который не связался с сервером.
 */
function serverUnavailable(result: HttpFailure): boolean {
  return result.status === null || result.status >= 500;
}

/**
 * Неудача со статусом 2xx при !result.ok — бывает только у страницы-предупреждения туннеля,
 * когда fetch вернул 200 с текстовым телом вместо JSON. Сервис авторизации считает это недоступностью.
 */
function isNotApiFailure(result: HttpFailure): boolean {
  return result.status !== null && result.status >= 200 && result.status < 300;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readUser(value: unknown): AuthUser | null {
  if (!isRecord(value) || typeof value['id'] !== 'string' || typeof value['email'] !== 'string') {
    return null;
  }
  return { id: value['id'], email: value['email'] };
}

/** Ответ входа или регистрации: {token, expiresAt, user}; null — ответ не того вида. */
function readSessionResponse(body: unknown): StoredSession | null {
  if (!isRecord(body) || typeof body['token'] !== 'string' || body['token'] === '' || typeof body['expiresAt'] !== 'string') {
    return null;
  }
  const user = readUser(body['user']);
  return user === null ? null : { token: body['token'], expiresAt: body['expiresAt'], user };
}

/** Ответ GET /api/auth/session: {expiresAt, user} — срока и пользователя, без токена. */
function readSessionCheck(body: unknown): { expiresAt: string; user: AuthUser } | null {
  if (!isRecord(body) || typeof body['expiresAt'] !== 'string') {
    return null;
  }
  const user = readUser(body['user']);
  return user === null ? null : { expiresAt: body['expiresAt'], user };
}

/** Запись из хранилища как сессия; null — запись повреждена. */
function readStoredSession(value: unknown): StoredSession | null {
  if (!isRecord(value) || typeof value['token'] !== 'string' || value['token'] === '') {
    return null;
  }
  const expiresAt = value['expiresAt'];
  if (expiresAt !== null && typeof expiresAt !== 'string') {
    return null;
  }
  const user = readUser(value['user']);
  return user === null ? null : { token: value['token'], expiresAt, user };
}

/** Хранилище, недоступное целиком (запретено настройками браузера): читается пустым, записи игнорируются. */
const NO_STORAGE: SessionStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};

/**
 * Хранилище сессии на localStorage. Сам объект localStorage берётся при первой операции:
 * недоступное хранилище не ломает запуск страницы, а сессия просто живёт до перезагрузки.
 */
export function createBrowserSessionStorage(): SessionStorage {
  let base: SessionStorage | null = null;
  function storage(): SessionStorage {
    if (base === null) {
      try {
        base = window.localStorage;
      } catch {
        base = NO_STORAGE;
      }
    }
    return base;
  }
  return {
    getItem: (key) => storage().getItem(key),
    setItem: (key, value) => storage().setItem(key, value),
    removeItem: (key) => storage().removeItem(key),
  };
}

/** Хранилище, которое не бросает исключений через границу сервиса. */
function safeStorage(storage: SessionStorage): SessionStorage {
  return {
    getItem(key) {
      try {
        return storage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem(key, value) {
      try {
        storage.setItem(key, value);
      } catch {
        // Записать не удалось: сессия не переживёт перезагрузку, но работает дальше.
      }
    },
    removeItem(key) {
      try {
        storage.removeItem(key);
      } catch {
        // Удалять нечего.
      }
    },
  };
}

/**
 * Создаёт сервис авторизации на локальном REST API.
 *
 * Если в адресе страницы были параметры восстановления, сессия из ссылки записывается сразу,
 * а первое событие (password-recovery) получает первый подписант — синхронно при подписке:
 * окно «Новый пароль» открывается при запуске. При первой подписке сессия из хранилища
 * проверяется на сервере в фоне: 200 уточняет срок, 401 удаляет сессию (событие signed-out),
 * нет сети или сбой сервера — ничего не меняется, а проверка повторяется через
 * SESSION_CHECK_RETRY_MS, пока сервер не ответит.
 */
export function createHttpAuthService(options: HttpAuthServiceOptions): HttpAuthService {
  const fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const apiUrl = options.apiUrl ?? '/api';
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const now = options.now ?? ((): Date => new Date());
  const storage = safeStorage(options.storage ?? createBrowserSessionStorage());
  const listeners = new Set<(event: AuthEvent) => void>();
  let checked = false;
  /** Отложенный повтор фоновой проверки — пока сервер недоступен. */
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** Пользователь из ссылки восстановления — событие ждёт первого подписанта. */
  let recoveryUser: AuthUser | null = null;
  /** Сервер недоступен при фоновой проверке — событие server-unavailable отправлено один раз. */
  let unavailable = false;

  function emit(event: AuthEvent): void {
    for (const listener of [...listeners]) {
      listener(event);
    }
  }

  function writeSession(session: StoredSession): void {
    storage.setItem(options.storageKey, JSON.stringify(session));
  }

  /** Сессия из хранилища; повреждённая запись удаляется. */
  function readSession(): StoredSession | null {
    const raw = storage.getItem(options.storageKey);
    if (raw === null) {
      return null;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
    const session = readStoredSession(parsed);
    if (session === null) {
      storage.removeItem(options.storageKey);
      return null;
    }
    return session;
  }

  /** Действующая сессия: из хранилища и не истёкшая; истёкшая удаляется. */
  function currentSession(): StoredSession | null {
    const session = readSession();
    if (session === null) {
      return null;
    }
    if (session.expiresAt !== null && Date.parse(session.expiresAt) <= now().getTime()) {
      storage.removeItem(options.storageKey);
      return null;
    }
    return session;
  }

  function token(): string | null {
    const session = currentSession();
    return session === null ? null : session.token;
  }

  /**
   * Отменяет отложенный повтор проверки: сессия сменилась или исчезла — прежней цепочке
   * продолжать нечего.
   */
  function cancelCheckRetry(): void {
    if (retryTimer !== null) {
      globalThis.clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function invalidate(): void {
    unavailable = false;
    if (readSession() === null) {
      return;
    }
    cancelCheckRetry();
    storage.removeItem(options.storageKey);
    emit({ type: 'signed-out', user: null, reason: 'rejected' });
  }

  /** Неудача ответа сервера; 401 означает, что токена больше нет — сессия удаляется. */
  function failureOf(result: HttpFailure): ServiceError {
    if (result.status === 401) {
      invalidate();
    }
    return result.error;
  }

  function endpoint(path: string): string {
    return `${apiUrl}/auth/${path}`;
  }

  /** Вход или регистрация: сессия из ответа сохраняется, подписанты получают signed-in. */
  async function openSession(path: 'login' | 'signup', email: string, password: string): Promise<AuthResult> {
    const result = await requestJson<unknown>(fetchImpl, endpoint(path), {
      method: 'POST',
      body: { email, password },
      timeoutMs,
    });
    if (!result.ok) {
      return { ok: false, error: failureOf(result) };
    }
    const session = readSessionResponse(result.body);
    if (session === null) {
      return { ok: false, error: { code: null, message: null, network: false } };
    }
    // Новая сессия получена от ответившего сервера: повторы проверки прежней уже не нужны.
    cancelCheckRetry();
    unavailable = false;
    writeSession(session);
    emit({ type: 'signed-in', user: session.user });
    return { ok: true };
  }

  /**
   * Фоновая проверка сохранённой сессии: сервер уточняет срок или отвергает токен.
   *
   * Сервер недоступен — сессия остаётся как была, и проверка повторяется через
   * SESSION_CHECK_RETRY_MS, пока он не ответит. Повторенный успех означает, что сервер снова
   * на связи: подписанты получают token-refreshed, и ядро синхронизации возобновляет сверку
   * или сохранение, неудачные из-за недоступности сервера. Успех проверки при старте события
   * не даёт: сверка данных и так начинается при запуске.
   *
   * retried — проверка повторена после недоступности сервера.
   */
  function checkSession(retried: boolean): void {
    const session = currentSession();
    if (session === null) {
      return;
    }
    void requestJson<unknown>(fetchImpl, endpoint('session'), { token: session.token, timeoutMs }).then((result) => {
      // Пока шёл запрос, сессия могла смениться (вход, восстановление пароля) или исчезнуть (выход):
      // ответ относится к прежнему токену и ни на что не влияет.
      if (currentSession()?.token !== session.token) {
        return;
      }
      if (!result.ok) {
        // 401 — токена больше нет: сессия удаляется, подписанты получают signed-out.
        if (result.status === 401) {
          invalidate();
        } else if (serverUnavailable(result) || isNotApiFailure(result)) {
          // Первая недоступность — событие для подписантов, повторы не дублируют.
          if (!unavailable) {
            unavailable = true;
            emit({ type: 'server-unavailable', user: session.user });
          }
          retryTimer = globalThis.setTimeout(() => {
            retryTimer = null;
            checkSession(true);
          }, SESSION_CHECK_RETRY_MS);
        }
        // Прочий отказ (4xx) — не недоступность: сессия остаётся как была, решит следующий запрос.
        return;
      }
      unavailable = false;
      const check = readSessionCheck(result.body);
      if (check === null) {
        return;
      }
      writeSession({ token: session.token, expiresAt: check.expiresAt, user: check.user });
      if (retried) {
        emit({ type: 'token-refreshed', user: check.user });
      }
    });
  }

  const recovery = options.recovery ?? null;
  if (recovery !== null) {
    // Ссылка восстановления открыта: токен из якоря — полноценная сессия, срок назовёт сервер.
    unavailable = false;
    const user: AuthUser = { id: recovery.userId, email: recovery.email };
    writeSession({ token: recovery.token, expiresAt: null, user });
    recoveryUser = user;
  }

  return {
    async getSession() {
      const session = currentSession();
      return session === null ? null : session.user;
    },

    onAuthStateChange(listener) {
      listeners.add(listener);
      if (recoveryUser !== null) {
        const user = recoveryUser;
        recoveryUser = null;
        listener({ type: 'password-recovery', user });
      }
      if (!checked) {
        checked = true;
        checkSession(false);
      }
      return () => {
        listeners.delete(listener);
      };
    },

    async signUp(email, password) {
      const result = await openSession('signup', email, password);
      return result.ok ? { ok: true, needsConfirmation: false } : result;
    },

    signIn(email, password) {
      return openSession('login', email, password);
    },

    async signOut() {
      unavailable = false;
      const session = readSession();
      if (session === null) {
        return;
      }
      // Проверять прежнюю сессию больше нечего; отложенный ответ о ней ничего не восстановит.
      cancelCheckRetry();
      storage.removeItem(options.storageKey);
      emit({ type: 'signed-out', user: null, reason: 'sign-out' });
      try {
        await requestJson<unknown>(fetchImpl, endpoint('logout'), { method: 'POST', token: session.token, timeoutMs });
      } catch {
        // Выход — решение пользователя: от ответа сервера он не зависит.
      }
    },

    async resetPasswordForEmail(email, redirectTo) {
      const result = await requestJson<unknown>(fetchImpl, endpoint('recover'), {
        method: 'POST',
        body: { email, redirectTo },
        timeoutMs,
      });
      return result.ok ? { ok: true } : { ok: false, error: failureOf(result) };
    },

    async updatePassword(newPassword) {
      const result = await requestJson<unknown>(fetchImpl, endpoint('password'), {
        method: 'PUT',
        body: { password: newPassword },
        token: token(),
        timeoutMs,
      });
      return result.ok ? { ok: true } : { ok: false, error: failureOf(result) };
    },

    token,

    invalidate,
  };
}
