/**
 * Приложение аккаунта: связывает представление аккаунта (ui/authView.ts) с сервисом авторизации.
 *
 * Проверяет поля формы, выполняет запросы входа, регистрации, восстановления и смены пароля,
 * показывает ошибки на русском языке. Реагирует на события аккаунта: при входе закрывает окно,
 * при открытии ссылки восстановления открывает ввод нового пароля (после сохранения в окне
 * остаётся одно сообщение — без поля и кнопки), при выходе возвращает кнопку к «Войти»,
 * а если сессию отверг сервер — открывает окно входа с предложением войти снова.
 * Пункты меню кнопки аккаунта — «Выйти», «Повторить», «Настроить вкладки», «Версии данных» —
 * передаются сервису и приложениям. За статус синхронизации и вопрос о данных отвечает
 * createCloudSyncApp — с тем же представлением.
 */
import { authErrorMessage, emailIssue, passwordIssue, signInIssue } from '../domain/auth';
import type { AuthUser, ServiceError } from '../domain/types';
import type { AuthService } from '../services/authService';
import type { AuthInput, AuthView } from '../ui/authView';

/** Сообщения приложения аккаунта. */
export const AUTH_APP_MESSAGES = {
  /** Регистрация с подтверждением email: вход будет выполнен после перехода по ссылке из письма. */
  confirmEmail: (email: string): string =>
    `Аккаунт создан. Проверьте почту: на ${email} отправлена ссылка для подтверждения регистрации.`,
  /**
   * Ссылка восстановления запрошена. Почтового сервера нет: ссылку печатает локальный сервер
   * (консоль и файл в data/outbox/).
   */
  resetSent: (email: string): string =>
    `Ссылка для сброса пароля (${email}) выведена в консоль сервера и сохранена в data/outbox/`,
  /** Новый пароль сохранён. */
  passwordSaved: 'Новый пароль сохранён.',
  /**
   * Сервер отверг сохранённую сессию — чаще всего ответив на отложенную проверку, когда он
   * снова стал доступен: вход нужно выполнить снова, окно входа открывается само.
   */
  sessionRejected: 'Сессия завершена на сервере. Войдите снова, чтобы продолжить синхронизацию.',
} as const;

/** Зависимости для создания приложения аккаунта. */
export interface AuthAppDependencies {
  readonly auth: AuthService;
  readonly view: AuthView;
  /**
   * Адрес страницы приложения — по нему ссылка восстановления возвращает пользователя.
   * Без параметров адреса и якоря; сервер принимает его только с тем же host, что у страницы.
   */
  readonly redirectUrl: string;
  /** Повторяет неудачное действие синхронизации — пункт меню «Повторить». */
  readonly retry: () => void;
  /** Открывает окно настройки вкладок — пункт меню «Настроить вкладки». */
  readonly configureTabs: () => void;
  /** Открывает окно «Версии данных» — пункт меню «Версии данных». */
  readonly showHistory?: () => void;
}

/** Приложение аккаунта. */
export interface AuthApp {
  start(): void;
  stop(): void;
}

/** Проблема заполнения формы; null — можно отправлять. */
export function authInputIssue(input: AuthInput): string | null {
  switch (input.mode) {
    case 'signin':
      return signInIssue(input.email, input.password);
    case 'signup':
      return emailIssue(input.email) ?? passwordIssue(input.password);
    case 'reset':
      return emailIssue(input.email);
    case 'new-password':
      return passwordIssue(input.password);
  }
}

/** Создаёт приложение аккаунта. */
export function createAuthApp(deps: AuthAppDependencies): AuthApp {
  const { auth, view } = deps;
  let started = false;
  /** Номер запроса: ответ прежнего запроса или остановленного приложения игнорируется. */
  let request = 0;
  let user: AuthUser | null = null;
  let stopAuth: (() => void) | null = null;
  const stops: (() => void)[] = [];

  function showFailure(error: ServiceError): void {
    view.setFormMessage({ kind: 'warning', text: authErrorMessage(error) });
  }

  function showInfo(text: string): void {
    view.setFormMessage({ kind: 'info', text });
  }

  /** Выполняет запрос формы и, если ответ не устарел, передаёт его в done. */
  async function run<T>(query: () => Promise<T>, done: (result: T) => void): Promise<void> {
    const current = ++request;
    view.setBusy(true);
    view.setFormMessage(null);
    const result = await query();
    if (!started || current !== request) {
      return;
    }
    view.setBusy(false);
    done(result);
  }

  /** Обрабатывает отправленную форму. */
  async function submit(input: AuthInput): Promise<void> {
    if (!started) {
      return;
    }
    const issue = authInputIssue(input);
    if (issue !== null) {
      view.setFormMessage({ kind: 'warning', text: issue });
      return;
    }

    switch (input.mode) {
      case 'signin':
        await run(
          () => auth.signIn(input.email, input.password),
          (result) => {
            if (result.ok) {
              view.close();
            } else {
              showFailure(result.error);
            }
          },
        );
        return;
      case 'signup':
        await run(
          () => auth.signUp(input.email, input.password),
          (signedUp) => {
            if (!signedUp.ok) {
              showFailure(signedUp.error);
            } else if (signedUp.needsConfirmation) {
              showInfo(AUTH_APP_MESSAGES.confirmEmail(input.email));
            }
            // Без подтверждения email окно закрывает событие входа.
          },
        );
        return;
      case 'reset':
        await run(
          () => auth.resetPasswordForEmail(input.email, deps.redirectUrl),
          (result) => {
            if (result.ok) {
              showInfo(AUTH_APP_MESSAGES.resetSent(input.email));
            } else {
              showFailure(result.error);
            }
          },
        );
        return;
      case 'new-password':
        await run(
          () => auth.updatePassword(input.password),
          (result) => {
            if (!result.ok) {
              showFailure(result.error);
              return;
            }
            // Поле и кнопка больше не нужны: окно переходит к итогу — одно сообщение о сохранении,
            // а закрывает его пользователь. Окно, закрытое до ответа или переключённое на другой
            // режим, не открывается снова: закрытие окна запрос не отменяет, но результат не требует
            // внимания.
            if (view.isOpen() && view.mode() === 'new-password') {
              view.open('password-saved');
              showInfo(AUTH_APP_MESSAGES.passwordSaved);
            }
          },
        );
        return;
    }
  }

  const app: AuthApp = {
    start() {
      if (started) {
        return;
      }
      started = true;

      stops.push(
        view.onSignOut(() => {
          void auth.signOut();
        }),
        view.onRetry(() => {
          deps.retry();
        }),
        view.onConfigureTabs(() => {
          deps.configureTabs();
        }),
        view.onShowHistory(() => {
          deps.showHistory?.();
        }),
        view.onSubmit((input) => {
          void submit(input);
        }),
      );

      stopAuth = auth.onAuthStateChange((event) => {
        if (event.type === 'signed-out') {
          user = null;
          view.setAccount(null);
          // Сервер отверг сессию — не «Выйти»: пользователь считал себя вошедшим, и вход нужно
          // выполнить снова. Так бывает, когда сервер, недоступный при запуске, отвечает на отложенную
          // проверку сессии: окно входа открывается само, с объяснением.
          if (event.reason === 'rejected') {
            view.open('signin');
            showInfo(AUTH_APP_MESSAGES.sessionRejected);
          }
          return;
        }
        // Событие недоступности сервера не меняет состояние окна аккаунта.
        if (event.type === 'server-unavailable') {
          return;
        }
        if (event.user === null) {
          return;
        }
        user = event.user;
        view.setAccount(event.user);
        if (event.type === 'password-recovery') {
          view.open('new-password');
          return;
        }
        if (event.type === 'signed-in' && view.isOpen() && (view.mode() === 'signin' || view.mode() === 'signup')) {
          view.close();
        }
      });

      void auth.getSession().then((current) => {
        if (started && user === null && current !== null) {
          user = current;
          view.setAccount(current);
        }
      });
    },

    stop() {
      if (!started) {
        return;
      }
      started = false;
      request += 1;
      for (const stop of stops.splice(0)) {
        stop();
      }
      if (stopAuth !== null) {
        stopAuth();
        stopAuth = null;
      }
    },
  };

  return app;
}
