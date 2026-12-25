/**
 * Сервис авторизации — граница между приложением и облачным аккаунтом (Supabase Auth).
 *
 * Приложение работает только с интерфейсом AuthService: реализация на @supabase/supabase-js
 * подключается в main.ts, в тестах её подменяют фейком. Неудача возвращается результатом
 * с ошибкой ServiceError, а не исключением: приложение переводит ошибку на русский язык (domain/auth.ts).
 */
import { isAuthApiError, isAuthRetryableFetchError } from '@supabase/supabase-js';
import type { AuthChangeEvent, AuthError, Session, SupabaseClient, User } from '@supabase/supabase-js';
import type { AuthEvent, AuthUser, ServiceError, ServiceFailure, ServiceSuccess } from '../domain/types';

/** Успешная регистрация. */
export interface SignUpSuccess extends ServiceSuccess {
  /**
   * true — на почту отправлена ссылка подтверждения: аккаунт создан, но вход не выполнен,
   * пока ссылка не открыта. false — регистрация сразу входит в аккаунт.
   */
  readonly needsConfirmation: boolean;
}

/** Результат регистрации. */
export type SignUpResult = SignUpSuccess | ServiceFailure;

/** Результат входа, восстановления и смены пароля. */
export type AuthResult = ServiceSuccess | ServiceFailure;

/** Сервис авторизации по email и паролю. */
export interface AuthService {
  /** Текущий пользователь или null, если вход не выполнен. */
  getSession(): Promise<AuthUser | null>;
  /** Подписывает на события входа, выхода, восстановления пароля и обновления токена; возвращает функцию отписки. */
  onAuthStateChange(listener: (event: AuthEvent) => void): () => void;
  /**
   * Регистрирует пользователя. При включённом подтверждении email сервер не выдаёт занятый
   * адрес: отвечает успехом без пользователя или с пользователем, у которого пуст список
   * identities. Ответ с пустым identities реализация возвращает неудачей с кодом
   * user_already_exists; ответ вовсе без пользователя неотличим от обычной регистрации —
   * он читается как «нужно подтвердить почту».
   */
  signUp(email: string, password: string): Promise<SignUpResult>;
  /** Входит по email и паролю. */
  signIn(email: string, password: string): Promise<AuthResult>;
  /**
   * Выходит из аккаунта. Сервер недоступен — сессия всё равно убирается из браузера: «Выйти» — решение
   * пользователя, и автоматическое восстановление входа не должно его отменить. Отозвать сессию
   * на сервере в этом случае нельзя — она остаётся действовать до истечения.
   */
  signOut(): Promise<void>;
  /**
   * Отправляет письмо со ссылкой для сброса пароля. redirectTo — адрес страницы приложения,
   * по которому ссылка возвращает пользователя; адрес должен быть разрешён в настройках сервиса.
   */
  resetPasswordForEmail(email: string, redirectTo: string): Promise<AuthResult>;
  /** Ставит новый пароль — после перехода по ссылке из письма (событие password-recovery). */
  updatePassword(newPassword: string): Promise<AuthResult>;
}

/** Пользователь SDK: приложению нужны только идентификатор и адрес. */
function toAuthUser(user: User): AuthUser {
  return { id: user.id, email: user.email ?? '' };
}

/**
 * Переводит ошибку SDK в ServiceError. Код и текст берутся у сервера; нет сети — запрос не дошёл
 * до сервера (статус 0). Ответ сервера с ошибкой 5xx сетевой ошибкой не считается.
 */
export function toServiceError(error: AuthError): ServiceError {
  return {
    code: isAuthApiError(error) ? (error.code ?? null) : null,
    message: error.message,
    network: isAuthRetryableFetchError(error) && error.status === 0,
  };
}

/**
 * Переводит событие SDK в событие приложения; null — событие приложению не нужно.
 *
 * INITIAL_SESSION — восстановленная при загрузке сессия — для приложения это вход.
 * USER_UPDATED приходит после смены пароля: пользователь тот же, для приложения это обновление токена.
 */
export function toAuthEvent(event: AuthChangeEvent, session: Session | null): AuthEvent | null {
  const user = session === null ? null : toAuthUser(session.user);
  switch (event) {
    case 'INITIAL_SESSION':
    case 'SIGNED_IN':
      return user === null ? null : { type: 'signed-in', user };
    case 'PASSWORD_RECOVERY':
      return user === null ? null : { type: 'password-recovery', user };
    case 'TOKEN_REFRESHED':
    case 'USER_UPDATED':
      return user === null ? null : { type: 'token-refreshed', user };
    case 'SIGNED_OUT':
      return { type: 'signed-out', user: null };
    default:
      return null;
  }
}

/** Результат с ошибкой SDK, если ошибка есть, иначе успех. */
function resultOf(error: AuthError | null): AuthResult {
  return error === null ? { ok: true } : { ok: false, error: toServiceError(error) };
}

/** Создаёт сервис авторизации на клиенте Supabase (services/supabaseClient.ts). */
export function createSupabaseAuthService(client: SupabaseClient): AuthService {
  const auth = client.auth;
  return {
    async getSession() {
      const { data } = await auth.getSession();
      return data.session === null ? null : toAuthUser(data.session.user);
    },

    onAuthStateChange(listener) {
      const { data } = auth.onAuthStateChange((event, session) => {
        const mapped = toAuthEvent(event, session);
        if (mapped !== null) {
          listener(mapped);
        }
      });
      return () => {
        data.subscription.unsubscribe();
      };
    },

    async signUp(email, password) {
      const response = await auth.signUp({ email, password });
      if (response.error !== null) {
        return { ok: false, error: toServiceError(response.error) };
      }
      // Успех с пользователем без identities — занятый email (см. AuthService.signUp).
      const identities = response.data.user?.identities;
      if (identities !== null && identities !== undefined && identities.length === 0) {
        return { ok: false, error: { code: 'user_already_exists', message: null, network: false } };
      }
      return { ok: true, needsConfirmation: response.data.session === null };
    },

    async signIn(email, password) {
      const { error } = await auth.signInWithPassword({ email, password });
      return resultOf(error);
    },

    async signOut() {
      // Без сети SDK оставляет сессию в хранилище — иначе вход, восстановленный при следующем открытии,
      // был бы потерян из-за неудачного запроса. Для выхода это не подходит: сессия убирается хотя бы
      // из этого браузера (scope: 'local' — выход не зависит от сети), а сервер отзывает её, когда доступен.
      const { error } = await auth.signOut();
      if (error !== null) {
        await auth.signOut({ scope: 'local' });
      }
    },

    async resetPasswordForEmail(email, redirectTo) {
      const { error } = await auth.resetPasswordForEmail(email, { redirectTo });
      return resultOf(error);
    },

    async updatePassword(newPassword) {
      const { error } = await auth.updateUser({ password: newPassword });
      return resultOf(error);
    },
  };
}
