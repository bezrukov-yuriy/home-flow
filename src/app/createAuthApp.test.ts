import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { AUTH_APP_MESSAGES, createAuthApp } from './createAuthApp';
import type { AuthApp, AuthAppDependencies } from './createAuthApp';
import { AUTH_MESSAGES } from '../domain/auth';
import { NO_NETWORK_MESSAGE } from '../domain/serviceError';
import type { AuthEvent, AuthUser, ServiceFailure } from '../domain/types';
import type { AuthResult, AuthService, SignUpResult } from '../services/authService';
import { AUTH_BUSY_LABELS, createAuthView } from '../ui/authView';
import type { AuthView, AuthViewElements } from '../ui/authView';

const ALICE: AuthUser = { id: 'user-alice', email: 'alice@example.test' };
const REDIRECT_URL = 'http://localhost:4173/';

function failure(code: string | null, message: string | null, network = false): ServiceFailure {
  return { ok: false, error: { code, message, network } };
}

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
}

/** Промис, который разрешает тест: ответ сервиса задерживается. */
function deferred<T>(): Deferred<T> {
  const holder: { resolve?: (value: T) => void } = {};
  const promise = new Promise<T>((resolve) => {
    holder.resolve = resolve;
  });
  return {
    promise,
    resolve(value) {
      holder.resolve?.(value);
    },
  };
}

function signUpResult(needsConfirmation: boolean): SignUpResult {
  return { ok: true, needsConfirmation };
}

class FakeAuthService implements AuthService {
  session: AuthUser | null = null;
  readonly listeners = new Set<(event: AuthEvent) => void>();
  readonly getSession = vi.fn<() => Promise<AuthUser | null>>(async () => this.session);
  readonly onAuthStateChange = vi.fn<(listener: (event: AuthEvent) => void) => () => void>((listener) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  });
  readonly signUp = vi.fn<AuthService['signUp']>().mockResolvedValue(signUpResult(true));
  readonly signIn = vi.fn<AuthService['signIn']>().mockResolvedValue({ ok: true });
  readonly signOut = vi.fn<AuthService['signOut']>().mockResolvedValue(undefined);
  readonly resetPasswordForEmail = vi.fn<AuthService['resetPasswordForEmail']>().mockResolvedValue({ ok: true });
  readonly updatePassword = vi.fn<AuthService['updatePassword']>().mockResolvedValue({ ok: true });

  emit(event: AuthEvent) {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}

/** Разметка настоящей страницы: <main> с кнопкой аккаунта и <dialog> — окно аккаунта. */
function loadPageMarkup(): void {
  const html = readFileSync('plan.html', 'utf8');
  const main = /<main[\s\S]*<\/main>/.exec(html)?.[0] ?? '';
  const dialog = /<dialog[\s\S]*<\/dialog>/.exec(html)?.[0] ?? '';
  document.body.innerHTML = main + dialog;
}

function element<T extends HTMLElement>(id: string, constructor: { new (): T }): T {
  const found = document.getElementById(id);
  if (!(found instanceof constructor)) {
    throw new Error(`в разметке страницы нет элемента #${id}`);
  }
  return found;
}

function settle(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });
}

describe('createAuthApp', () => {
  let auth: FakeAuthService;
  let view: AuthView;
  let retry: Mock<() => void>;
  let configureTabs: Mock<() => void>;
  let showHistory: Mock<() => void>;
  let app: AuthApp;

  /** Действие пользователя: заполнить поля и отправить форму. */
  function fill(email: string, password: string): void {
    element('auth-email', HTMLInputElement).value = email;
    element('auth-password', HTMLInputElement).value = password;
  }

  function submitForm(): Promise<void> {
    element('auth-form', HTMLFormElement).requestSubmit();
    return settle();
  }

  /** Действие пользователя: открыть меню кнопки аккаунта и выбрать в нём пункт. */
  function chooseMenuItem(id: string): void {
    element('account-button', HTMLButtonElement).click();
    element(id, HTMLButtonElement).click();
  }

  function message(): { hidden: boolean; text: string; kind: string } {
    const found = element('auth-message', HTMLElement);
    return { hidden: found.hasAttribute('hidden'), text: found.textContent ?? '', kind: found.className };
  }

  beforeEach(() => {
    loadPageMarkup();
    const elements: AuthViewElements = {
      dialog: element('auth-dialog', HTMLDialogElement),
      accountButton: element('account-button', HTMLButtonElement),
      accountMenu: element('account-menu', HTMLElement),
      accountStatus: element('account-status', HTMLElement),
    };
    view = createAuthView(elements);
    auth = new FakeAuthService();
    retry = vi.fn<() => void>();
    configureTabs = vi.fn<() => void>();
    showHistory = vi.fn<() => void>();
    const deps: AuthAppDependencies = { auth, view, redirectUrl: REDIRECT_URL, retry, configureTabs, showHistory };
    app = createAuthApp(deps);
  });

  afterEach(() => {
    app.stop();
    document.body.innerHTML = '';
  });

  describe('account menu', () => {
    it('after start a restored session shows the address and the menu offers «Выйти», not «Войти»', async () => {
      auth.session = ALICE;
      app.start();
      await settle();

      expect(element('account-email', HTMLElement).textContent).toBe('alice@example.test');
      element('account-button', HTMLButtonElement).click();

      expect(element('account-menu', HTMLElement).hidden).toBe(false);
      expect(element('account-menu-signout', HTMLButtonElement).hidden).toBe(false);
      expect(element('account-menu-signin', HTMLButtonElement).hidden).toBe(true);
    });

    it('a sign-in event also remembers the user: the menu offers «Выйти»', async () => {
      app.start();
      await settle();

      auth.emit({ type: 'signed-in', user: ALICE });
      element('account-button', HTMLButtonElement).click();

      expect(element('account-menu-signout', HTMLButtonElement).hidden).toBe(false);
    });

    it('without an account the menu offers «Войти», which opens the sign-in window', async () => {
      app.start();
      await settle();

      chooseMenuItem('account-menu-signin');

      expect(view.isOpen()).toBe(true);
      expect(view.mode()).toBe('signin');
    });

    it('«Выйти» before start and after stop asks nothing; after start it asks the service to sign out', async () => {
      view.setAccount(ALICE);

      chooseMenuItem('account-menu-signout');
      await settle();
      expect(auth.signOut).not.toHaveBeenCalled();

      app.start();
      await settle();
      chooseMenuItem('account-menu-signout');
      await settle();
      expect(auth.signOut).toHaveBeenCalledTimes(1);

      app.stop();
      chooseMenuItem('account-menu-signout');
      await settle();
      expect(auth.signOut).toHaveBeenCalledTimes(1);
    });
  });

  describe('sign-in', () => {
    beforeEach(async () => {
      app.start();
      view.open('signin');
      fill('alice@example.test', 'secret-1');
      await settle();
    });

    it('success closes the window: the address without spaces around it', async () => {
      fill('  alice@example.test ', 'secret-1');

      await submitForm();

      expect(auth.signIn).toHaveBeenCalledWith('alice@example.test', 'secret-1');
      expect(view.isOpen()).toBe(false);
    });

    it('a wrong password is reported in Russian and the window stays open for another try', async () => {
      auth.signIn.mockResolvedValueOnce(failure('invalid_credentials', 'Invalid login credentials'));

      await submitForm();

      expect(message()).toEqual({ hidden: false, text: AUTH_MESSAGES.invalidCredentials, kind: 'auth-message auth-message-warning' });
      expect(view.isOpen()).toBe(true);
      expect(element('auth-submit', HTMLButtonElement).disabled).toBe(false);
    });

    it('no network is reported as such', async () => {
      auth.signIn.mockResolvedValueOnce(failure(null, 'Failed to fetch', true));

      await submitForm();

      expect(message().text).toBe(NO_NETWORK_MESSAGE);
    });

    it('no network → the no-network message', async () => {
      const deps: AuthAppDependencies = { auth, view, redirectUrl: REDIRECT_URL, retry, configureTabs };
      app.stop();
      app = createAuthApp(deps);
      app.start();
      view.open('signin');
      fill('alice@example.test', 'secret-1');
      await settle();

      auth.signIn.mockResolvedValueOnce(failure(null, 'Failed to fetch', true));

      await submitForm();

      expect(message().text).toBe(NO_NETWORK_MESSAGE);
    });

    it('an empty address or password is caught before any request', async () => {
      fill('', 'secret-1');
      await submitForm();
      expect(message().text).toBe(AUTH_MESSAGES.emailRequired);

      fill('alice@example.test', '');
      await submitForm();
      expect(message().text).toBe(AUTH_MESSAGES.passwordRequired);

      expect(auth.signIn).not.toHaveBeenCalled();
    });

    it('a malformed address is caught before any request; a short password is not', async () => {
      fill('alice', '123');
      await submitForm();
      expect(message().text).toBe(AUTH_MESSAGES.invalidEmail);

      fill('alice@example.test', '123');
      await submitForm();
      expect(auth.signIn).toHaveBeenLastCalledWith('alice@example.test', '123');
    });

    it('a sign-in event closes the window that is open', () => {
      auth.emit({ type: 'signed-in', user: ALICE });

      expect(view.isOpen()).toBe(false);
    });

    it('the previous message is cleared when the form is sent again', async () => {
      fill('', '');
      await submitForm();
      expect(message().hidden).toBe(false);

      fill('alice@example.test', 'secret-1');
      const pending = deferred<AuthResult>();
      auth.signIn.mockReturnValueOnce(pending.promise);
      element('auth-form', HTMLFormElement).requestSubmit();
      await settle();

      expect(message().hidden).toBe(true);
      expect(element('auth-submit', HTMLButtonElement).disabled).toBe(true);

      pending.resolve({ ok: true });
      await settle();
      expect(view.isOpen()).toBe(false);
    });

    it('while the request is in flight the window shows the loader; the answer hides it', async () => {
      const pending = deferred<AuthResult>();
      auth.signIn.mockReturnValueOnce(pending.promise);
      element('auth-form', HTMLFormElement).requestSubmit();
      await settle();

      expect(element('auth-loading', HTMLElement).hidden).toBe(false);
      expect(element('auth-loading-text', HTMLElement).textContent).toBe(AUTH_BUSY_LABELS.signin);
      expect(auth.signIn).toHaveBeenCalledTimes(1);

      pending.resolve(failure('invalid_credentials', 'Invalid login credentials'));
      await settle();

      expect(element('auth-loading', HTMLElement).hidden).toBe(true);
      expect(view.isOpen()).toBe(true);
      expect(message().text).toBe(AUTH_MESSAGES.invalidCredentials);
    });

    it('no request — no loader: a form error is shown without it', async () => {
      fill('', '');

      await submitForm();

      expect(element('auth-loading', HTMLElement).hidden).toBe(true);
      expect(message().hidden).toBe(false);
    });

    it('a window closed while the request is in flight hides the loader at once', async () => {
      const pending = deferred<AuthResult>();
      auth.signIn.mockReturnValueOnce(pending.promise);
      element('auth-form', HTMLFormElement).requestSubmit();
      await settle();
      expect(element('auth-loading', HTMLElement).hidden).toBe(false);

      element('auth-close', HTMLButtonElement).click();

      expect(view.isOpen()).toBe(false);
      expect(element('auth-loading', HTMLElement).hidden).toBe(true);

      pending.resolve({ ok: true });
      await settle();
      expect(element('auth-loading', HTMLElement).hidden).toBe(true);
    });
  });

  describe('sign-up', () => {
    beforeEach(async () => {
      app.start();
      view.open('signup');
      fill('alice@example.test', 'secret-1');
      await settle();
    });

    it('a short password is caught before any request', async () => {
      fill('alice@example.test', '12345');

      await submitForm();

      expect(message().text).toBe(AUTH_MESSAGES.passwordTooShort);
      expect(auth.signUp).not.toHaveBeenCalled();
    });

    it('an account that needs email confirmation: a message to check the mail, the window stays', async () => {
      auth.signUp.mockResolvedValueOnce(signUpResult(true));

      await submitForm();

      expect(auth.signUp).toHaveBeenCalledWith('alice@example.test', 'secret-1');
      expect(message()).toEqual({ hidden: false, text: AUTH_APP_MESSAGES.confirmEmail('alice@example.test'), kind: 'auth-message auth-message-info' });
      expect(view.isOpen()).toBe(true);
      expect(view.mode()).toBe('signup');
    });

    it('a registered email is reported and not sent again', async () => {
      auth.signUp.mockResolvedValueOnce(failure('user_already_exists', null));

      await submitForm();

      expect(message().text).toBe(AUTH_MESSAGES.userExists);
    });

    it('without email confirmation the sign-in event closes the window', async () => {
      auth.signUp.mockImplementationOnce(async () => {
        auth.emit({ type: 'signed-in', user: ALICE });
        return signUpResult(false);
      });

      await submitForm();

      expect(view.isOpen()).toBe(false);
      expect(message().hidden).toBe(true);
    });
  });

  describe('password reset', () => {
    beforeEach(async () => {
      app.start();
      view.open('reset');
      await settle();
    });

    it('sends the address with the return address of the application and reports the letter', async () => {
      element('auth-email', HTMLInputElement).value = ' alice@example.test ';

      await submitForm();

      expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('alice@example.test', REDIRECT_URL);
      expect(message().text).toBe(AUTH_APP_MESSAGES.resetSent('alice@example.test'));
      expect(view.isOpen()).toBe(true);
    });

    it('a failure is reported in Russian', async () => {
      auth.resetPasswordForEmail.mockResolvedValueOnce(failure('over_request_rate_limit', null));

      element('auth-email', HTMLInputElement).value = 'alice@example.test';
      await submitForm();

      expect(message().text).toBe(AUTH_MESSAGES.rateLimited);
    });

    it('an empty address is caught before any request', async () => {
      element('auth-email', HTMLInputElement).value = '   ';
      await submitForm();

      expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
      expect(message().text).toBe(AUTH_MESSAGES.emailRequired);
    });
  });

  describe('new password', () => {
    beforeEach(async () => {
      app.start();
      await settle();
    });

    it('the password-recovery event opens the window in the new-password mode', () => {
      auth.emit({ type: 'password-recovery', user: ALICE });

      expect(view.isOpen()).toBe(true);
      expect(view.mode()).toBe('new-password');
      expect(element('account-email', HTMLElement).textContent).toBe('alice@example.test');
    });

    it('a new password is sent; the window stays with the only message that it is saved', async () => {
      auth.emit({ type: 'password-recovery', user: ALICE });
      element('auth-password', HTMLInputElement).value = 'new-secret-1';

      await submitForm();

      expect(auth.updatePassword).toHaveBeenCalledWith('new-secret-1');
      expect(message()).toEqual({ hidden: false, text: AUTH_APP_MESSAGES.passwordSaved, kind: 'auth-message auth-message-info' });
      // Поля и кнопки в окне больше нет — одно сообщение; закрывает окно пользователь.
      expect(view.isOpen()).toBe(true);
      expect(view.mode()).toBe('password-saved');
      expect(element('auth-password-field', HTMLElement).hidden).toBe(true);
      expect(element('auth-submit', HTMLButtonElement).hidden).toBe(true);
      expect(element('auth-password', HTMLInputElement).value).toBe('');
      expect(element('auth-loading', HTMLElement).hidden).toBe(true);
    });

    it('a failure keeps the field for another try; the repeated submit saves the password', async () => {
      auth.emit({ type: 'password-recovery', user: ALICE });
      element('auth-password', HTMLInputElement).value = 'new-secret-1';
      auth.updatePassword.mockResolvedValueOnce(failure('invalid_token', null));

      await submitForm();

      expect(view.mode()).toBe('new-password');
      expect(message().kind).toBe('auth-message auth-message-warning');
      expect(element('auth-password-field', HTMLElement).hidden).toBe(false);
      expect(element('auth-submit', HTMLButtonElement).hidden).toBe(false);
      expect(element('auth-submit', HTMLButtonElement).disabled).toBe(false);

      element('auth-password', HTMLInputElement).value = 'new-secret-2';

      await submitForm();

      expect(auth.updatePassword).toHaveBeenLastCalledWith('new-secret-2');
      expect(message().text).toBe(AUTH_APP_MESSAGES.passwordSaved);
      expect(view.mode()).toBe('password-saved');
      expect(element('auth-password-field', HTMLElement).hidden).toBe(true);
    });

    it('the window closed before the answer stays closed', async () => {
      const pending = deferred<AuthResult>();
      auth.updatePassword.mockReturnValueOnce(pending.promise);
      auth.emit({ type: 'password-recovery', user: ALICE });
      element('auth-password', HTMLInputElement).value = 'new-secret-1';
      element('auth-form', HTMLFormElement).requestSubmit();
      await settle();
      expect(element('auth-loading', HTMLElement).hidden).toBe(false);

      element('auth-close', HTMLButtonElement).click();

      pending.resolve({ ok: true });
      await settle();

      expect(auth.updatePassword).toHaveBeenCalledWith('new-secret-1');
      expect(view.isOpen()).toBe(false);
      // Сообщение о сохранении не ждёт в следующем открытом окне.
      view.open('signin');
      expect(view.mode()).toBe('signin');
      expect(message().hidden).toBe(true);
    });

    it('the window switched to another mode before the answer is not switched to the result', async () => {
      const pending = deferred<AuthResult>();
      auth.updatePassword.mockReturnValueOnce(pending.promise);
      auth.emit({ type: 'password-recovery', user: ALICE });
      element('auth-password', HTMLInputElement).value = 'new-secret-1';
      element('auth-form', HTMLFormElement).requestSubmit();
      await settle();

      view.open('signin');
      pending.resolve({ ok: true });
      await settle();

      expect(view.mode()).toBe('signin');
      expect(element('auth-password-field', HTMLElement).hidden).toBe(false);
      expect(element('auth-submit', HTMLButtonElement).hidden).toBe(false);
    });

    it('a short new password is caught before any request', async () => {
      auth.emit({ type: 'password-recovery', user: ALICE });
      element('auth-password', HTMLInputElement).value = '123';

      await submitForm();

      expect(auth.updatePassword).not.toHaveBeenCalled();
      expect(message().text).toBe(AUTH_MESSAGES.passwordTooShort);
    });

    it('the window of the new password was open when the user signed out: the account button offers to sign in again', () => {
      auth.emit({ type: 'password-recovery', user: ALICE });
      auth.emit({ type: 'signed-out', user: null });

      expect(element('account-email', HTMLElement).textContent).toBe('Войти');
    });
  });

  describe('a session rejected by the server', () => {
    beforeEach(async () => {
      app.start();
      await settle();
      auth.emit({ type: 'signed-in', user: ALICE });
    });

    it('opens the sign-in window with an explanation: the entrance has to be performed again', () => {
      auth.emit({ type: 'signed-out', user: null, reason: 'rejected' });

      expect(element('account-email', HTMLElement).textContent).toBe('Войти');
      expect(element('account-status', HTMLElement).hidden).toBe(true);
      expect(view.isOpen()).toBe(true);
      expect(view.mode()).toBe('signin');
      expect(message()).toEqual({
        hidden: false,
        text: AUTH_APP_MESSAGES.sessionRejected,
        kind: 'auth-message auth-message-info',
      });
      expect(element('auth-email-field', HTMLElement).hidden).toBe(false);
      expect(element('auth-password-field', HTMLElement).hidden).toBe(false);
      expect(element('auth-submit', HTMLButtonElement).hidden).toBe(false);
    });

    it('replaces the open window of another mode and takes the focus to the address field', () => {
      view.open('reset');
      element('auth-password', HTMLInputElement).value = 'secret-1';

      auth.emit({ type: 'signed-out', user: null, reason: 'rejected' });

      expect(view.mode()).toBe('signin');
      expect(element('auth-password', HTMLInputElement).value).toBe('');
      expect(message().text).toBe(AUTH_APP_MESSAGES.sessionRejected);
      expect(document.activeElement).toBe(element('auth-email', HTMLInputElement));
    });

    it('«Выйти» opens nothing: the user decided to leave', () => {
      auth.emit({ type: 'signed-out', user: null, reason: 'sign-out' });

      expect(view.isOpen()).toBe(false);
      expect(element('account-email', HTMLElement).textContent).toBe('Войти');
    });

    it('a rejected session after a restored one: the answer of getSession does not bring the account back', async () => {
      // Сессия из хранилища ещё восстанавливается, когда сервер уже отвергла её.
      const session = deferred<AuthUser | null>();
      auth.getSession.mockReturnValue(session.promise);
      app.stop();
      app.start();
      auth.emit({ type: 'signed-out', user: null, reason: 'rejected' });

      session.resolve(null);
      await settle();

      expect(view.isOpen()).toBe(true);
      expect(view.mode()).toBe('signin');
      expect(element('account-email', HTMLElement).textContent).toBe('Войти');
    });
  });

  describe('sign-out, retry and tabs settings', () => {
    it('«Выйти» asks the service to sign out; the signed-out event returns the button and the menu to «Войти»', async () => {
      app.start();
      await settle();
      auth.emit({ type: 'signed-in', user: ALICE });

      chooseMenuItem('account-menu-signout');
      await settle();
      expect(auth.signOut).toHaveBeenCalledTimes(1);

      auth.emit({ type: 'signed-out', user: null });

      expect(element('account-email', HTMLElement).textContent).toBe('Войти');
      expect(element('account-menu-signout', HTMLButtonElement).hidden).toBe(true);
      expect(element('account-menu-signin', HTMLButtonElement).hidden).toBe(false);
      expect(view.isOpen()).toBe(false);
    });

    it('«Повторить» appears with a sync error and is passed to the sync application', async () => {
      app.start();
      await settle();
      view.setAccount(ALICE);
      expect(element('account-menu-retry', HTMLButtonElement).hidden).toBe(true);

      view.setError('Ошибка');
      expect(element('account-menu-retry', HTMLButtonElement).hidden).toBe(false);

      chooseMenuItem('account-menu-retry');

      expect(retry).toHaveBeenCalledTimes(1);
    });

    it('«Настроить вкладки» opens the tabs settings window', async () => {
      app.start();
      await settle();

      chooseMenuItem('account-menu-tabs');

      expect(configureTabs).toHaveBeenCalledTimes(1);
      expect(view.isOpen()).toBe(false);
    });

    it('«Версии данных» calls showHistory once, and not after stop()', async () => {
      app.start();
      await settle();

      chooseMenuItem('account-menu-history');

      expect(showHistory).toHaveBeenCalledTimes(1);

      app.stop();
      chooseMenuItem('account-menu-history');

      expect(showHistory).toHaveBeenCalledTimes(1);
    });

    it('without the showHistory dependency the click is harmless', async () => {
      const deps: AuthAppDependencies = { auth, view, redirectUrl: REDIRECT_URL, retry, configureTabs };
      app.stop();
      app = createAuthApp(deps);
      app.start();
      await settle();

      chooseMenuItem('account-menu-history');

      expect(view.isOpen()).toBe(false);
    });

    it('a token refresh changes nothing in the window', async () => {
      app.start();
      await settle();
      view.open('reset');
      element('auth-email', HTMLInputElement).value = 'alice@example.test';

      auth.emit({ type: 'token-refreshed', user: ALICE });

      expect(view.mode()).toBe('reset');
      expect(view.isOpen()).toBe(true);
      expect(element('auth-email', HTMLInputElement).value).toBe('alice@example.test');
    });
  });

  describe('stale responses', () => {
    it('a response that arrives after stop() is ignored', async () => {
      app.start();
      view.open('signin');
      await settle();
      fill('alice@example.test', 'secret-1');
      const pending = deferred<AuthResult>();
      auth.signIn.mockReturnValueOnce(pending.promise);
      element('auth-form', HTMLFormElement).requestSubmit();
      await settle();

      app.stop();
      pending.resolve(failure('invalid_credentials', 'Invalid login credentials'));
      await settle();

      expect(message().hidden).toBe(true);
    });

    it('a response of an earlier request does not override a later one', async () => {
      app.start();
      view.open('signin');
      await settle();
      const first = deferred<AuthResult>();
      auth.signIn.mockReturnValueOnce(first.promise);
      fill('alice@example.test', 'wrong-1');
      element('auth-form', HTMLFormElement).requestSubmit();
      await settle();

      // Пока первый запрос в полёте, пользователь перешёл к регистрации и отправил вторую форму.
      element('auth-links', HTMLElement).querySelector('button')?.click();
      expect(view.mode()).toBe('signup');
      fill('alice@example.test', 'secret-1');
      await submitForm();
      expect(message().text).toBe(AUTH_APP_MESSAGES.confirmEmail('alice@example.test'));

      first.resolve(failure('invalid_credentials', 'Invalid login credentials'));
      await settle();

      expect(message().text).toBe(AUTH_APP_MESSAGES.confirmEmail('alice@example.test'));
      expect(view.isOpen()).toBe(true);
      expect(element('auth-submit', HTMLButtonElement).disabled).toBe(false);
    });
  });

  it('the sync application shows itself through the same view', () => {
    view.setAccount(ALICE);
    view.setStatus('synced');
    view.setError(null);

    expect(element('account-email', HTMLElement).textContent).toBe('alice@example.test');
    expect(element('account-status-label', HTMLElement).textContent).toBe('Сохранено в облако');
  });
});
