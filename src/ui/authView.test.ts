import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncStatus } from '../domain/types';
import { AUTH_BUSY_LABELS, AUTH_MODES, AUTH_SUBMIT_LABELS, createAuthView } from './authView';
import type { AuthInput, AuthView, AuthViewElements } from './authView';

/** Сужает T | null к T после проверки expect().not.toBeNull(). */
function notNull<T>(value: T | null): NonNullable<T> {
  expect(value).not.toBeNull();
  return value as NonNullable<T>;
}
import { describeSyncConflict } from '../domain/cloudSync';
import { NO_VISIBLE_DIFFERENCE } from '../domain/dataOverview';
import type { ConfigSection } from '../domain/dataOverview';
import type { SyncConflictInfo } from '../domain/cloudSync';

const ALICE = { id: 'user-alice', email: 'alice@example.test' };

/** Разметка настоящей страницы: <main> с кнопкой аккаунта и <dialog> — окно аккаунта. */
function loadPageMarkup(): void {
  // В happy-dom import.meta.url — не файловый адрес, путь берётся от корня проекта.
  const html = readFileSync('plan.html', 'utf8');
  const main = /<main[\s\S]*<\/main>/.exec(html)?.[0] ?? '';
  const dialog = /<dialog id="auth-dialog"[\s\S]*<\/dialog>/.exec(html)?.[0] ?? '';
  document.body.innerHTML = main + dialog;
}

function element<T extends HTMLElement>(id: string, constructor: { new (): T }): T {
  const found = document.getElementById(id);
  if (!(found instanceof constructor)) {
    throw new Error(`в разметке страницы нет элемента #${id}`);
  }
  return found;
}

function elements(): AuthViewElements {
  return {
    dialog: element('auth-dialog', HTMLDialogElement),
    accountButton: element('account-button', HTMLButtonElement),
    accountMenu: element('account-menu', HTMLElement),
    accountStatus: element('account-status', HTMLElement),
  };
}

describe('createAuthView', () => {
  let view: AuthView;
  let dialog: HTMLDialogElement;
  let accountButton: HTMLButtonElement;
  let accountStatus: HTMLElement;

  const field = (id: string): HTMLElement => element(id, HTMLElement);

  /** Имя иконки индикатора — из data-icon; иконка меняется по статусу. */
  const statusIconName = (): string | undefined => field('account-status-icon').dataset['icon'];

  function linkLabels(): string[] {
    return [...element('auth-links', HTMLElement).querySelectorAll('button')].map((button) => button.textContent ?? '');
  }

  function fill(email: string, password: string): void {
    element('auth-email', HTMLInputElement).value = email;
    element('auth-password', HTMLInputElement).value = password;
  }

  function submitForm(): void {
    element('auth-form', HTMLFormElement).requestSubmit();
  }

  beforeEach(() => {
    loadPageMarkup();
    ({ dialog, accountButton, accountStatus } = elements());
    view = createAuthView(elements());
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('is built from the page markup; a missing element is named in the error', () => {
    expect(view.isOpen()).toBe(false);
    expect(view.mode()).toBe('signin');

    document.getElementById('auth-email')?.remove();
    expect(() => createAuthView(elements())).toThrow('#auth-email');
  });

  describe('account button and status indicator', () => {
    it('without an account the button offers to sign in and the indicator is hidden', () => {
      expect(field('account-email').textContent).toBe('Войти');
      expect(accountButton.getAttribute('aria-label')).toBe('Войти');
      expect(accountButton.getAttribute('data-account')).toBeNull();
      expect(field('account-avatar').hidden).toBe(true);
      expect(field('account-menu-user').hidden).toBe(true);
      expect(accountStatus.hidden).toBe(true);
    });

    it('with an account the button shows the address and the indicator the status', () => {
      view.setAccount(ALICE);

      expect(field('account-email').textContent).toBe('alice@example.test');
      expect(accountButton.getAttribute('aria-label')).toBe('Аккаунт: alice@example.test');
      expect(accountButton.title).toBe('Аккаунт: alice@example.test');
      // Аватар — первая буква адреса заглавной; адрес целиком — над пунктами меню
      expect(accountButton.getAttribute('data-account')).toBe('in');
      expect(field('account-avatar').hidden).toBe(false);
      expect(field('account-avatar').textContent).toBe('A');
      expect(field('account-menu-user').hidden).toBe(false);
      expect(field('account-menu-user').textContent).toBe('alice@example.test');
      expect(accountStatus.hidden).toBe(false);
      expect(accountStatus.dataset['status']).toBe('idle');
      expect(statusIconName()).toBe('cloud');
      expect(field('account-status-label').textContent).toBe('Синхронизация включена');
    });

    it('signing out returns the sign-in look of the button', () => {
      view.setAccount(ALICE);
      view.setAccount(null);

      expect(accountButton.getAttribute('data-account')).toBeNull();
      expect(field('account-avatar').hidden).toBe(true);
      expect(field('account-avatar').textContent).toBe('');
      expect(field('account-email').textContent).toBe('Войти');
      expect(field('account-menu-user').hidden).toBe(true);
      expect(field('account-menu-user').textContent).toBe('');
    });

    it('every status has its own icon and full text for screen readers and the status button', () => {
      view.setAccount(ALICE);

      const expected: readonly (readonly [SyncStatus, string, string])[] = [
        ['syncing', 'refresh-cw', 'Синхронизация…'],
        ['synced', 'check', 'Сохранено в облако'],
        ['error', 'triangle-exclamation-point', 'Ошибка синхронизации'],
        ['offline', 'triangle-exclamation-point', 'Нет сети: изменения сохранены в браузере'],
      ];
      for (const [status, icon, label] of expected) {
        view.setStatus(status);
        expect(accountStatus.dataset['status']).toBe(status);
        expect(statusIconName()).toBe(icon);
        expect(field('account-status-label').textContent).toBe(label);
        expect(element('account-status-toggle', HTMLButtonElement).getAttribute('aria-label')).toBe(label);
      }
    });

    it('the status icon is a single SVG hidden from screen readers, empty without an account', () => {
      const icon = field('account-status-icon');

      expect(icon.textContent).toBe('');
      expect(icon.children.length).toBe(0);
      expect(icon.dataset['icon']).toBe('');

      view.setAccount(ALICE);

      expect(icon.children.length).toBe(1);
      const svg = icon.firstElementChild;
      expect(svg?.namespaceURI).toBe('http://www.w3.org/2000/svg');
      expect(svg?.getAttribute('class')).toBe('icon');
      expect(svg?.getAttribute('aria-hidden')).toBe('true');
      expect(svg?.children.length).toBeGreaterThan(0);
      expect(icon.textContent).toBe('');
    });

    it('an error text replaces the status text until it is cleared', () => {
      view.setAccount(ALICE);
      view.setStatus('error');

      view.setError('Данные в облаке не читаются: данные браузера не изменены');

      expect(field('account-status-label').textContent).toBe('Данные в облаке не читаются: данные браузера не изменены');
      expect(element('account-status-toggle', HTMLButtonElement).getAttribute('aria-label')).toBe(
        'Данные в облаке не читаются: данные браузера не изменены',
      );

      view.setError(null);

      expect(field('account-status-label').textContent).toBe('Ошибка синхронизации');
    });

    it('no network keeps its own status text: the data is safe in the browser, and the menu offers «Повторить»', () => {
      view.setAccount(ALICE);
      view.setStatus('offline');

      view.setError('Нет соединения с сервером');

      expect(field('account-status-label').textContent).toBe('Нет сети: изменения сохранены в браузере');
      expect(element('account-status-popup', HTMLElement).textContent).toBe('Нет сети: изменения сохранены в браузере');
      expect(element('account-menu-retry', HTMLButtonElement).hidden).toBe(false);
    });

    it('signing out returns the button to «Войти» and hides the indicator', () => {
      view.setAccount(ALICE);
      view.setAccount(null);

      expect(field('account-email').textContent).toBe('Войти');
      expect(accountStatus.hidden).toBe(true);
    });
  });

  describe('account menu', () => {
    const menu = (): HTMLElement => element('account-menu', HTMLElement);
    const item = (id: string): HTMLButtonElement => element(id, HTMLButtonElement);

    /** Видимые пункты меню — по id, в порядке показа. */
    function items(): string[] {
      return [...menu().querySelectorAll('button')]
        .filter((button) => !button.hidden)
        .map((button) => button.id);
    }

    it('a click on the account button opens the menu; a second click closes it', () => {
      expect(menu().hidden).toBe(true);
      expect(accountButton.getAttribute('aria-expanded')).toBe('false');
      expect(accountButton.getAttribute('aria-controls')).toBe('account-menu');

      accountButton.click();

      expect(menu().hidden).toBe(false);
      expect(accountButton.getAttribute('aria-expanded')).toBe('true');

      accountButton.click();

      expect(menu().hidden).toBe(true);
      expect(accountButton.getAttribute('aria-expanded')).toBe('false');
    });

    it('signed out, the menu offers «Войти» and «Настроить вкладки»', () => {
      accountButton.click();

      expect(items()).toEqual(['account-menu-signin', 'account-menu-tabs', 'account-menu-history']);
      expect(item('account-menu-signin').textContent).toBe('Войти');
    });

    it('signed in, the menu offers «Настроить вкладки», «Версии данных» and «Выйти»; a sync error adds «Повторить»', () => {
      view.setAccount(ALICE);
      accountButton.click();

      expect(items()).toEqual(['account-menu-tabs', 'account-menu-history', 'account-menu-signout']);
      expect(item('account-menu-tabs').textContent).toBe('Настроить вкладки');
      expect(item('account-menu-history').textContent).toBe('Версии данных');
      expect(item('account-menu-signout').textContent).toBe('Выйти');

      view.setError('Нет соединения с сервером');
      expect(items()).toEqual(['account-menu-retry', 'account-menu-tabs', 'account-menu-history', 'account-menu-signout']);

      view.setError(null);
      expect(items()).toEqual(['account-menu-tabs', 'account-menu-history', 'account-menu-signout']);
    });

    it('an open menu follows the account', () => {
      accountButton.click();
      view.setAccount(ALICE);
      expect(items()).toEqual(['account-menu-tabs', 'account-menu-history', 'account-menu-signout']);

      view.setAccount(null);
      expect(items()).toEqual(['account-menu-signin', 'account-menu-tabs', 'account-menu-history']);
    });

    it('a click inside the menu keeps it open; a click outside and Esc close it', () => {
      accountButton.click();

      menu().click();
      expect(menu().hidden).toBe(false);

      document.body.click();
      expect(menu().hidden).toBe(true);

      accountButton.click();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(menu().hidden).toBe(true);
    });

    it('the menu and the status popup never stay open together', () => {
      view.setAccount(ALICE);
      accountButton.click();

      element('account-status-toggle', HTMLButtonElement).click();
      expect(menu().hidden).toBe(true);
      expect(field('account-status-popup').hidden).toBe(false);

      accountButton.click();
      expect(menu().hidden).toBe(false);
      expect(field('account-status-popup').hidden).toBe(true);
    });

    it('«Войти» closes the menu and opens the sign-in window', () => {
      accountButton.click();

      item('account-menu-signin').click();

      expect(menu().hidden).toBe(true);
      expect(view.isOpen()).toBe(true);
      expect(view.mode()).toBe('signin');
    });

    it('«Выйти», «Повторить», «Настроить вкладки» and «Версии данных» close the menu, report their clicks and open nothing', () => {
      const signOut = vi.fn();
      const retry = vi.fn();
      const configureTabs = vi.fn();
      const showHistory = vi.fn();
      view.onSignOut(signOut);
      view.onRetry(retry);
      view.onConfigureTabs(configureTabs);
      view.onShowHistory(showHistory);
      view.setAccount(ALICE);
      view.setError('Ошибка');

      accountButton.click();
      item('account-menu-signout').click();
      expect(signOut).toHaveBeenCalledTimes(1);
      expect(menu().hidden).toBe(true);

      accountButton.click();
      item('account-menu-retry').click();
      expect(retry).toHaveBeenCalledTimes(1);
      expect(menu().hidden).toBe(true);

      accountButton.click();
      item('account-menu-tabs').click();
      expect(configureTabs).toHaveBeenCalledTimes(1);
      expect(menu().hidden).toBe(true);

      accountButton.click();
      item('account-menu-history').click();
      expect(showHistory).toHaveBeenCalledTimes(1);
      expect(menu().hidden).toBe(true);

      expect(view.isOpen()).toBe(false);
    });

    it('«Версии данных» closes the menu, reports the click through onShowHistory, opens nothing', () => {
      const showHistory = vi.fn();
      view.onShowHistory(showHistory);

      accountButton.click();
      item('account-menu-history').click();

      expect(showHistory).toHaveBeenCalledTimes(1);
      expect(menu().hidden).toBe(true);
      expect(view.isOpen()).toBe(false);
    });

    it('after unsubscribing the menu items report nothing', () => {
      const signOut = vi.fn();
      const retry = vi.fn();
      const configureTabs = vi.fn();
      const showHistory = vi.fn();
      view.onSignOut(signOut)();
      view.onRetry(retry)();
      view.onConfigureTabs(configureTabs)();
      view.onShowHistory(showHistory)();
      view.setAccount(ALICE);
      view.setError('Ошибка');
      accountButton.click();

      item('account-menu-signout').click();
      accountButton.click();
      item('account-menu-retry').click();
      accountButton.click();
      item('account-menu-tabs').click();
      accountButton.click();
      item('account-menu-history').click();

      expect(signOut).not.toHaveBeenCalled();
      expect(retry).not.toHaveBeenCalled();
      expect(configureTabs).not.toHaveBeenCalled();
      expect(showHistory).not.toHaveBeenCalled();
    });

    it('a chosen item returns the focus to the account button', () => {
      accountButton.click();
      item('account-menu-tabs').focus();

      item('account-menu-tabs').click();

      expect(document.activeElement).toBe(accountButton);
    });

    it('opening the account window closes the menu', () => {
      accountButton.click();

      view.open('signin');

      expect(menu().hidden).toBe(true);
    });
  });

  describe('status popup', () => {
    const toggle = (): HTMLButtonElement => element('account-status-toggle', HTMLButtonElement);
    const popup = (): HTMLElement => element('account-status-popup', HTMLElement);

    it('a click on the status icon opens the popup with the full status text; the icon button reports it', () => {
      view.setAccount(ALICE);
      expect(popup().hidden).toBe(true);
      expect(toggle().getAttribute('aria-expanded')).toBe('false');

      toggle().click();

      expect(popup().hidden).toBe(false);
      expect(popup().textContent).toBe('Синхронизация включена');
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(toggle().getAttribute('aria-controls')).toBe('account-status-popup');
    });

    it('a click on the glyph is a click on the icon button', () => {
      view.setAccount(ALICE);

      field('account-status-icon').click();

      expect(popup().hidden).toBe(false);
    });

    it('a second click on the icon closes the popup', () => {
      view.setAccount(ALICE);
      toggle().click();

      toggle().click();

      expect(popup().hidden).toBe(true);
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
    });

    it('while open, the popup follows the status and the error', () => {
      view.setAccount(ALICE);
      toggle().click();

      view.setStatus('synced');
      expect(popup().textContent).toBe('Сохранено в облако');
      expect(popup().hidden).toBe(false);

      view.setStatus('error');
      expect(popup().textContent).toBe('Ошибка синхронизации');

      view.setError('Данные в облаке не читаются: данные браузера не изменены');
      expect(popup().textContent).toBe('Данные в облаке не читаются: данные браузера не изменены');
      expect(popup().dataset['status']).toBe('error');
    });

    it('a click inside the popup keeps it open; a click outside closes it', () => {
      view.setAccount(ALICE);
      toggle().click();

      popup().click();
      expect(popup().hidden).toBe(false);

      document.body.click();
      expect(popup().hidden).toBe(true);
    });

    it('Esc closes the popup; other keys leave it open', () => {
      view.setAccount(ALICE);
      toggle().click();

      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
      expect(popup().hidden).toBe(false);

      toggle().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(popup().hidden).toBe(true);
    });

    it('a closed popup ignores clicks and keys: nothing fails after it is hidden', () => {
      view.setAccount(ALICE);
      toggle().click();
      toggle().click();

      expect(() => {
        document.body.click();
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      }).not.toThrow();
      expect(popup().hidden).toBe(true);
    });

    it('opening the account window closes the popup', () => {
      view.setAccount(ALICE);
      toggle().click();

      view.open('signin');

      expect(popup().hidden).toBe(true);
    });

    it('signing out closes the popup together with the indicator; signing in again does not reopen it', () => {
      view.setAccount(ALICE);
      toggle().click();

      view.setAccount(null);
      expect(popup().hidden).toBe(true);
      expect(accountStatus.hidden).toBe(true);

      view.setAccount(ALICE);
      expect(popup().hidden).toBe(true);
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
    });

    it('without an account the icon does not open the popup', () => {
      toggle().click();

      expect(popup().hidden).toBe(true);
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
    });
  });

  describe('modes', () => {
    it('sign-in: email and current password, links to sign-up and reset', () => {
      view.open('signin');

      expect(view.isOpen()).toBe(true);
      expect(dialog.open).toBe(true);
      expect(field('auth-title').textContent).toBe('Вход');
      expect(field('auth-email-field').hidden).toBe(false);
      expect(field('auth-password-field').hidden).toBe(false);
      expect(field('auth-password-label').textContent).toBe('Пароль');
      expect(element('auth-password', HTMLInputElement).autocomplete).toBe('current-password');
      expect(field('auth-submit').textContent).toBe(AUTH_SUBMIT_LABELS.signin);
      expect(linkLabels()).toEqual(['Регистрация', 'Забыли пароль?']);
      expect(element('auth-email', HTMLInputElement).autocomplete).toBe('email');
      expect(element('auth-email', HTMLInputElement).type).toBe('email');
      expect(document.activeElement).toBe(element('auth-email', HTMLInputElement));
    });

    it('sign-up: a new password with the minimum length, a link back to sign-in', () => {
      view.open('signup');

      expect(field('auth-title').textContent).toBe('Регистрация');
      expect(field('auth-password-label').textContent).toBe('Пароль');
      expect(element('auth-password', HTMLInputElement).autocomplete).toBe('new-password');
      expect(field('auth-password-hint').textContent).toBe('Минимум 6 символов');
      expect(field('auth-submit').textContent).toBe(AUTH_SUBMIT_LABELS.signup);
      expect(linkLabels()).toEqual(['Войти']);
    });

    it('reset: only the address, a link back to sign-in', () => {
      view.open('reset');

      expect(field('auth-title').textContent).toBe('Восстановление пароля');
      expect(field('auth-email-field').hidden).toBe(false);
      expect(field('auth-password-field').hidden).toBe(true);
      expect(field('auth-submit').textContent).toBe(AUTH_SUBMIT_LABELS.reset);
      expect(linkLabels()).toEqual(['Вернуться ко входу']);
    });

    it('new password: only the password, no links', () => {
      view.open('new-password');

      expect(field('auth-title').textContent).toBe('Новый пароль');
      expect(field('auth-email-field').hidden).toBe(true);
      expect(field('auth-password-field').hidden).toBe(false);
      expect(field('auth-password-label').textContent).toBe('Новый пароль');
      expect(element('auth-password', HTMLInputElement).autocomplete).toBe('new-password');
      expect(field('auth-submit').textContent).toBe(AUTH_SUBMIT_LABELS['new-password']);
      expect(linkLabels()).toEqual([]);
      expect(field('auth-links').hidden).toBe(true);
      expect(document.activeElement).toBe(element('auth-password', HTMLInputElement));
    });

    it('password saved: the window stays open without the fields and the button — only the message', () => {
      view.open('new-password');
      element('auth-password', HTMLInputElement).value = 'new-secret-1';

      view.open('password-saved');
      view.setFormMessage({ kind: 'info', text: 'Новый пароль сохранён.' });

      expect(view.isOpen()).toBe(true);
      expect(dialog.open).toBe(true);
      expect(view.mode()).toBe('password-saved');
      expect(field('auth-title').textContent).toBe('Новый пароль');
      expect(field('auth-intro').textContent).toBe('');
      // Сообщение — элемент формы: форма остаётся, а её поля и кнопка скрыты.
      expect(field('auth-form').hidden).toBe(false);
      expect(field('auth-email-field').hidden).toBe(true);
      expect(field('auth-password-field').hidden).toBe(true);
      expect(field('auth-submit').hidden).toBe(true);
      expect(field('auth-conflict').hidden).toBe(true);
      expect(field('auth-links').hidden).toBe(true);
      expect(field('auth-message').hidden).toBe(false);
      expect(field('auth-message').className).toBe('auth-message auth-message-info');
      // Введённый пароль не остаётся в скрытом поле.
      expect(element('auth-password', HTMLInputElement).value).toBe('');
      // Поле ушло — фокус не теряется: он на кнопке закрытия.
      expect(document.activeElement).toBe(element('auth-close', HTMLButtonElement));
      expect(field('auth-loading').hidden).toBe(true);
      expect(dialog.getAttribute('aria-busy')).toBe('false');
    });

    it('password saved: there is nothing to submit, and the user closes the window', () => {
      const listener = vi.fn<(input: AuthInput) => void>();
      view.onSubmit(listener);
      view.open('password-saved');

      submitForm();

      expect(listener).not.toHaveBeenCalled();
      expect(element('auth-submit', HTMLButtonElement).disabled).toBe(false);

      element('auth-close', HTMLButtonElement).click();

      expect(view.isOpen()).toBe(false);
    });

    it('a form mode after the saved password shows the fields and the button again', () => {
      view.open('password-saved');
      view.setFormMessage({ kind: 'info', text: 'Новый пароль сохранён.' });

      view.open('signin');

      expect(view.mode()).toBe('signin');
      expect(field('auth-form').hidden).toBe(false);
      expect(field('auth-email-field').hidden).toBe(false);
      expect(field('auth-password-field').hidden).toBe(false);
      expect(field('auth-submit').hidden).toBe(false);
      expect(field('auth-message').hidden).toBe(true);
      expect(field('auth-conflict').hidden).toBe(true);
    });

    it('every mode has a title, and the form modes are exactly those with fields', () => {
      const modes = Object.keys(AUTH_MODES);
      expect(modes.sort()).toEqual(['conflict', 'new-password', 'password-saved', 'reset', 'signin', 'signup']);
      for (const [mode, spec] of Object.entries(AUTH_MODES)) {
        expect(spec.title.length, mode).toBeGreaterThan(0);
        expect(spec.email || spec.password !== null, mode).toBe(spec.form !== null);
      }
      // Итог смены пароля — окно без полей, без кнопки и без ссылок: только сообщение приложения.
      expect(AUTH_MODES['password-saved']).toEqual({
        title: 'Новый пароль',
        intro: '',
        form: null,
        email: false,
        password: null,
        links: [],
      });
    });

    it('links switch the mode inside the open window', () => {
      view.open('signin');

      element('auth-links', HTMLElement).querySelector('button')?.click();
      expect(view.mode()).toBe('signup');
      expect(dialog.open).toBe(true);

      element('auth-links', HTMLElement).querySelector('button')?.click();
      expect(view.mode()).toBe('signin');

      element('auth-links', HTMLElement).querySelectorAll('button')[1]?.click();
      expect(view.mode()).toBe('reset');
    });

    it('changing the mode clears the password and the message', () => {
      view.open('signin');
      fill('alice@example.test', 'secret-1');
      view.setFormMessage({ kind: 'warning', text: 'Неверный email или пароль' });

      view.open('reset');

      expect(element('auth-password', HTMLInputElement).value).toBe('');
      expect(field('auth-message').hidden).toBe(true);
      expect(element('auth-email', HTMLInputElement).value).toBe('alice@example.test');
    });
  });

  describe('form', () => {
    it('a submit reports the mode and the fields: the address trimmed, the password as typed', () => {
      const listener = vi.fn<(input: AuthInput) => void>();
      view.onSubmit(listener);
      view.open('signup');
      fill('  alice@example.test  ', ' secret-1 ');

      submitForm();

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith({ mode: 'signup', email: 'alice@example.test', password: ' secret-1 ' });
    });

    it('the password does not stay in the field after a submit', () => {
      view.onSubmit(vi.fn<(input: AuthInput) => void>());
      view.open('signin');
      fill('alice@example.test', 'secret-1');

      submitForm();

      expect(element('auth-password', HTMLInputElement).value).toBe('');
      expect(element('auth-email', HTMLInputElement).value).toBe('alice@example.test');
    });

    it('while busy the submit button is disabled and the form is not reported', () => {
      const listener = vi.fn<(input: AuthInput) => void>();
      view.onSubmit(listener);
      view.open('signin');
      view.setBusy(true);
      expect(element('auth-submit', HTMLButtonElement).disabled).toBe(true);

      fill('alice@example.test', 'secret-1');
      submitForm();
      expect(listener).not.toHaveBeenCalled();

      view.setBusy(false);
      expect(element('auth-submit', HTMLButtonElement).disabled).toBe(false);
      submitForm();
      expect(listener).toHaveBeenCalledTimes(1);
    });

    it('nothing is reported while the form is hidden', () => {
      const listener = vi.fn<(input: AuthInput) => void>();
      view.onSubmit(listener);

      view.open('conflict');
      submitForm();

      expect(listener).not.toHaveBeenCalled();
    });

    it('a message is shown with its kind; null hides it', () => {
      view.open('signin');

      view.setFormMessage({ kind: 'warning', text: 'Неверный email или пароль' });
      const message = field('auth-message');
      expect(message.hidden).toBe(false);
      expect(message.textContent).toBe('Неверный email или пароль');
      expect(message.className).toBe('auth-message auth-message-warning');
      expect(message.getAttribute('role')).toBe('alert');

      view.setFormMessage({ kind: 'info', text: 'Ссылка отправлена' });
      expect(message.className).toBe('auth-message auth-message-info');

      view.setFormMessage(null);
      expect(message.hidden).toBe(true);
      expect(message.textContent).toBe('');
    });
  });

  describe('closing', () => {
    it('the close button closes the window and clears the password', () => {
      view.open('signin');
      fill('alice@example.test', 'secret-1');

      element('auth-close', HTMLButtonElement).click();

      expect(view.isOpen()).toBe(false);
      expect(element('auth-password', HTMLInputElement).value).toBe('');
    });

    it('a click on the backdrop closes, a click inside the window does not', () => {
      view.open('signin');
      field('auth-title').click();
      expect(view.isOpen()).toBe(true);

      dialog.click();
      expect(view.isOpen()).toBe(false);
    });

    it('the browser closing the window (Esc) clears the password and the busy state', () => {
      view.open('signin');
      view.setBusy(true);
      fill('alice@example.test', 'secret-1');

      dialog.close();

      expect(view.isOpen()).toBe(false);
      expect(element('auth-password', HTMLInputElement).value).toBe('');
      expect(element('auth-submit', HTMLButtonElement).disabled).toBe(false);
    });

    it('close() on a closed window changes nothing', () => {
      view.close();
      expect(view.isOpen()).toBe(false);
    });
  });

  describe('password visibility', () => {
    const password = (): HTMLInputElement => element('auth-password', HTMLInputElement);
    const toggle = (): HTMLButtonElement => element('auth-password-toggle', HTMLButtonElement);

    it('the password is hidden by default and the button offers to show it', () => {
      view.open('signin');

      expect(password().type).toBe('password');
      expect(toggle().type).toBe('button');
      expect(toggle().getAttribute('aria-pressed')).toBe('false');
      expect(toggle().getAttribute('aria-label')).toBe('Показать пароль');
      expect(toggle().title).toBe('Показать пароль');
      expect(toggle().getAttribute('aria-controls')).toBe('auth-password');
    });

    it('a click shows the password and the button offers to hide it; the next click hides it again', () => {
      view.open('signin');
      fill('alice@example.test', 'secret-1');

      toggle().click();

      expect(password().type).toBe('text');
      expect(password().value).toBe('secret-1');
      expect(toggle().getAttribute('aria-pressed')).toBe('true');
      expect(toggle().getAttribute('aria-label')).toBe('Скрыть пароль');
      expect(toggle().title).toBe('Скрыть пароль');

      toggle().click();

      expect(password().type).toBe('password');
      expect(password().value).toBe('secret-1');
      expect(toggle().getAttribute('aria-pressed')).toBe('false');
      expect(toggle().getAttribute('aria-label')).toBe('Показать пароль');
    });

    it('the icon follows the state: an open eye while the password is hidden, a crossed-out one while it is shown', () => {
      view.open('signin');
      const icon = (): string | null => toggle().querySelector('svg')?.getAttribute('data-icon') ?? null;

      expect(icon()).toBe('eye');
      expect(toggle().querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');

      toggle().click();

      expect(icon()).toBe('eye-off');
      // Иконка в кнопке одна — значок заменяется, а не добавляется рядом.
      expect(toggle().querySelectorAll('svg').length).toBe(1);

      toggle().click();

      expect(icon()).toBe('eye');
    });

    it('the button does not submit the form', () => {
      const listener = vi.fn<(input: AuthInput) => void>();
      view.onSubmit(listener);
      view.open('signin');
      fill('alice@example.test', 'secret-1');

      toggle().click();

      expect(listener).not.toHaveBeenCalled();
    });

    it('a pointer click returns focus to the field; activation from the keyboard keeps it on the button', () => {
      view.open('signin');
      password().focus();

      toggle().dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }));
      expect(password().type).toBe('text');
      expect(document.activeElement).toBe(password());

      toggle().focus();
      toggle().click();
      expect(password().type).toBe('password');
      expect(document.activeElement).toBe(toggle());
    });

    it('pressing the button with the mouse does not take the focus out of the field', () => {
      view.open('signin');

      const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      toggle().dispatchEvent(press);

      expect(press.defaultPrevented).toBe(true);
    });

    it('changing the mode and closing the window clear the field and hide the password again', () => {
      view.open('signin');
      toggle().click();

      view.open('signup');
      expect(password().value).toBe('');
      expect(password().type).toBe('password');
      expect(toggle().getAttribute('aria-pressed')).toBe('false');

      toggle().click();
      element('auth-close', HTMLButtonElement).click();
      expect(password().type).toBe('password');

      view.open('new-password');
      toggle().click();
      dialog.close();
      expect(password().type).toBe('password');
    });

    it('a submit keeps the choice to show: after an error the password is entered visibly again', () => {
      view.onSubmit(vi.fn<(input: AuthInput) => void>());
      view.open('signin');
      toggle().click();
      fill('alice@example.test', 'secret-1');

      submitForm();

      expect(password().value).toBe('');
      expect(password().type).toBe('text');
    });
  });

  describe('loader', () => {
    it('while busy the loader names the action of the mode; when not busy it is hidden', () => {
      view.open('signin');
      const loading = field('auth-loading');
      expect(loading.hidden).toBe(true);
      expect(dialog.getAttribute('aria-busy')).toBe('false');

      for (const mode of ['signin', 'signup', 'reset', 'new-password'] as const) {
        view.open(mode);
        view.setBusy(true);

        expect(loading.hidden).toBe(false);
        expect(field('auth-loading-text').textContent).toBe(AUTH_BUSY_LABELS[mode]);
        expect(dialog.getAttribute('aria-busy')).toBe('true');
      }

      view.setBusy(false);

      expect(loading.hidden).toBe(true);
      expect(field('auth-loading-text').textContent).toBe('');
      expect(dialog.getAttribute('aria-busy')).toBe('false');
    });

    it('every form mode has a loader label; changing the mode and closing the window hide the loader', () => {
      expect(Object.keys(AUTH_BUSY_LABELS).sort()).toEqual(['new-password', 'reset', 'signin', 'signup']);

      view.open('signin');
      view.setBusy(true);
      view.open('signup');
      expect(field('auth-loading').hidden).toBe(true);

      view.setBusy(true);
      dialog.close();
      expect(field('auth-loading').hidden).toBe(true);
    });

    it('the loader stays under the close button: the window can be closed while the request is in flight', () => {
      view.open('signin');
      view.setBusy(true);

      element('auth-close', HTMLButtonElement).click();

      expect(view.isOpen()).toBe(false);
      expect(element('auth-submit', HTMLButtonElement).disabled).toBe(false);
    });
  });

  describe('askConflict', () => {
    function makeConflictInfo(localModifiedAt: number | null, cloudUpdatedAt: string | null): SyncConflictInfo {
      const now = new Date(2026, 11, 22, 12, 0, 0);
      const local = new Map<string, string>([
        ['day-schedule', '[{"icon":"🌅","title":"встать","time":"09:00"}]'],
        ['todo-list', '[{"check":false,"title":"Купить молоко","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""}]'],
        ['daily-list', '[]'],
        ['shopping-list', ''],
      ]);
      const cloud = new Map<string, string>([
        ['day-schedule', '[{"icon":"🚿","title":"душ","time":"08:00"}]'],
        ['todo-list', '[{"check":false,"title":"Полить цветы","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""}]'],
        ['daily-list', '[]'],
        ['shopping-list', ''],
      ]);
      const sections = [
        { key: 'day-schedule', label: 'Расписание' },
        { key: 'todo-list', label: 'Задачи' },
        { key: 'daily-list', label: 'Ежедневные задачи' },
        { key: 'shopping-list', label: 'Покупки' },
      ];
      return describeSyncConflict([], sections, local, cloud, localModifiedAt, cloudUpdatedAt, now);
    }

    it('opens the question with two choices and resolves with the one chosen', async () => {
      const info = makeConflictInfo(null, null);
      const question = view.askConflict(info);

      expect(view.mode()).toBe('conflict');
      expect(field('auth-conflict').hidden).toBe(false);
      expect(field('auth-form').hidden).toBe(true);
      expect(field('auth-conflict-cloud').textContent).toBe('Загрузить данные из облака');
      expect(field('auth-conflict-local').textContent).toBe('Сохранить данные браузера в облако');
      expect(field('auth-links').hidden).toBe(true);
      expect(document.activeElement).toBe(element('auth-conflict-cloud', HTMLButtonElement));

      field('auth-conflict-local').click();

      await expect(question).resolves.toBe('local');
      expect(view.isOpen()).toBe(false);
    });

    it('resolves with the cloud choice', async () => {
      const info = makeConflictInfo(null, null);
      const question = view.askConflict(info);

      field('auth-conflict-cloud').click();

      await expect(question).resolves.toBe('cloud');
    });

    it('a closed window answers null', async () => {
      const info = makeConflictInfo(null, null);
      const question = view.askConflict(info);

      dialog.close();

      await expect(question).resolves.toBeNull();
    });

    it('switching the window to another mode answers null', async () => {
      const info = makeConflictInfo(null, null);
      const question = view.askConflict(info);

      view.open('signin');

      await expect(question).resolves.toBeNull();
      expect(view.mode()).toBe('signin');
    });

    it('a new question replaces the old one: the old answers null', async () => {
      const firstInfo = makeConflictInfo(null, null);
      const secondInfo = makeConflictInfo(null, null);
      const first = view.askConflict(firstInfo);
      const second = view.askConflict(secondInfo);

      await expect(first).resolves.toBeNull();
      field('auth-conflict-cloud').click();
      await expect(second).resolves.toBe('cloud');
    });

    it('the question opens over an open window and after a new question the window is open again', async () => {
      view.open('signin');
      const info = makeConflictInfo(null, null);

      const question = view.askConflict(info);
      expect(view.isOpen()).toBe(true);

      field('auth-conflict-cloud').click();
      await expect(question).resolves.toBe('cloud');

      const again = view.askConflict(makeConflictInfo(null, null));
      expect(view.isOpen()).toBe(true);
      field('auth-conflict-local').click();
      await expect(again).resolves.toBe('local');
    });

    it('badge "Свежее" is visible only on the newer side', async () => {
      const now = new Date(2026, 11, 22, 12, 0, 0);
      const local = new Map<string, string>([
        ['day-schedule', '[{"icon":"🌅","title":"встать","time":"09:00"}]'],
        ['todo-list', '[]'],
        ['daily-list', '[]'],
        ['shopping-list', ''],
      ]);
      const cloud = new Map<string, string>([
        ['day-schedule', '[{"icon":"🚿","title":"душ","time":"08:00"}]'],
        ['todo-list', '[]'],
        ['daily-list', '[]'],
        ['shopping-list', ''],
      ]);
      const sections = [
        { key: 'day-schedule', label: 'Расписание' },
        { key: 'todo-list', label: 'Задачи' },
        { key: 'daily-list', label: 'Ежедневные задачи' },
        { key: 'shopping-list', label: 'Покупки' },
      ];

      // Cloud is newer
      const infoCloud = describeSyncConflict([], sections, local, cloud, now.getTime() - 120_000, new Date(now.getTime() - 60_000).toISOString(), now);
      const q1 = view.askConflict(infoCloud);
      expect(field('auth-side-local-badge').hidden).toBe(true);
      expect(field('auth-side-cloud-badge').hidden).toBe(false);
      field('auth-conflict-cloud').click();
      await q1;

      // Local is newer
      const infoLocal = describeSyncConflict([], sections, local, cloud, now.getTime() - 60_000, new Date(now.getTime() - 120_000).toISOString(), now);
      const q2 = view.askConflict(infoLocal);
      expect(field('auth-side-local-badge').hidden).toBe(false);
      expect(field('auth-side-cloud-badge').hidden).toBe(true);
      field('auth-conflict-local').click();
      await q2;

      // Neither newer
      const infoNeither = describeSyncConflict([], sections, local, cloud, now.getTime() - 60_000, new Date(now.getTime() - 60_000).toISOString(), now);
      const q3 = view.askConflict(infoNeither);
      expect(field('auth-side-local-badge').hidden).toBe(true);
      expect(field('auth-side-cloud-badge').hidden).toBe(true);
      dialog.close();
      await q3;
    });

    it('primary class follows newer and is absent on both without recommendation', async () => {
      const now = new Date(2026, 11, 22, 12, 0, 0);
      const local = new Map<string, string>([['day-schedule', '[]'], ['todo-list', '[]'], ['daily-list', '[]'], ['shopping-list', '']]);
      const cloud = new Map<string, string>([['day-schedule', '[]'], ['todo-list', '[]'], ['daily-list', '[]'], ['shopping-list', '']]);
      const sections = [
        { key: 'day-schedule', label: 'Расписание' },
        { key: 'todo-list', label: 'Задачи' },
        { key: 'daily-list', label: 'Ежедневные задачи' },
        { key: 'shopping-list', label: 'Покупки' },
      ];

      // Cloud primary
      const infoCloud = describeSyncConflict([], sections, local, cloud, now.getTime() - 120_000, new Date(now.getTime() - 60_000).toISOString(), now);
      view.askConflict(infoCloud);
      expect(field('auth-conflict-cloud').classList.contains('auth-button-primary')).toBe(true);
      expect(field('auth-conflict-local').classList.contains('auth-button-primary')).toBe(false);
      dialog.close();

      // Local primary
      const infoLocal = describeSyncConflict([], sections, local, cloud, now.getTime() - 60_000, new Date(now.getTime() - 120_000).toISOString(), now);
      view.askConflict(infoLocal);
      expect(field('auth-conflict-local').classList.contains('auth-button-primary')).toBe(true);
      expect(field('auth-conflict-cloud').classList.contains('auth-button-primary')).toBe(false);
      dialog.close();

      // No primary
      const infoNeither = describeSyncConflict([], sections, local, cloud, now.getTime() - 60_000, new Date(now.getTime() - 60_000).toISOString(), now);
      view.askConflict(infoNeither);
      expect(field('auth-conflict-local').classList.contains('auth-button-primary')).toBe(false);
      expect(field('auth-conflict-cloud').classList.contains('auth-button-primary')).toBe(false);
      dialog.close();
    });

    it('time lines show localTime and cloudTime including unknown message', async () => {
      const now = new Date(2026, 11, 22, 12, 0, 0);
      const local = new Map<string, string>([['day-schedule', '[]'], ['todo-list', '[]'], ['daily-list', '[]'], ['shopping-list', '']]);
      const cloud = new Map<string, string>([['day-schedule', '[]'], ['todo-list', '[]'], ['daily-list', '[]'], ['shopping-list', '']]);
      const sections = [
        { key: 'day-schedule', label: 'Расписание' },
        { key: 'todo-list', label: 'Задачи' },
        { key: 'daily-list', label: 'Ежедневные задачи' },
        { key: 'shopping-list', label: 'Покупки' },
      ];

      // Both times known — use offsets that produce different plural forms
      const infoKnown = describeSyncConflict([], sections, local, cloud, now.getTime() - 366_000, new Date(now.getTime() - 121_000).toISOString(), now);
      const q1 = view.askConflict(infoKnown);
      expect(field('auth-side-local-time').hidden).toBe(false);
      expect(field('auth-side-cloud-time').hidden).toBe(false);
      // Local is ~6 min ago, cloud is ~2 min ago
      expect(field('auth-side-local-time').textContent).toContain('минут');
      expect(field('auth-side-cloud-time').textContent).toContain('минут');
      field('auth-conflict-cloud').click();
      await q1;

      // Unknown time
      const infoUnknown = describeSyncConflict([], sections, local, cloud, null, null, now);
      const q2 = view.askConflict(infoUnknown);
      expect(field('auth-side-local-time').textContent).toBe('Время изменения неизвестно');
      expect(field('auth-side-cloud-time').textContent).toBe('Время изменения неизвестно');
      dialog.close();
      await q2;
    });

    /** Тексты строк отличий (li.auth-side-diff) в строке раздела карточки. */
    function diffLines(side: 'local' | 'cloud', index = 0): string[] {
      const rows = field(`auth-side-${side}-sections`).querySelectorAll('.auth-side-section');
      const row = notNull(rows[index] as HTMLElement | null);
      return [...row.querySelectorAll('.auth-side-diff')].map((line) => line.textContent);
    }

    it('section rows show labels, counts, note and every differing record as a line; an equal section has no row', async () => {
      const now = new Date(2026, 11, 22, 12, 0, 0);
      // Local has three records the cloud lacks; the cloud has four the browser lacks —
      // more than three, and all of them are listed.
      const localItems = Array.from({ length: 8 }, (_, i) => `item${i + 1}`).join('\n');
      const cloudItems = Array.from({ length: 5 }, (_, i) => `item${i + 1}`).join('\n') + '\nextra1\nextra2\nextra3\nextra4';
      const local = new Map<string, string>([['day-schedule', localItems], ['todo-list', '[]'], ['daily-list', '[]'], ['shopping-list', '']]);
      const cloud = new Map<string, string>([['day-schedule', cloudItems], ['todo-list', '[]'], ['daily-list', '[]'], ['shopping-list', '']]);
      const sections = [
        { key: 'day-schedule', label: 'Расписание' },
        { key: 'todo-list', label: 'Задачи' },
      ];

      const info = describeSyncConflict([], sections, local, cloud, now.getTime() - 120_000, new Date(now.getTime() - 60_000).toISOString(), now);
      const q = view.askConflict(info);

      // Изменившийся раздел: класс, название, число записей своей стороны, пометка и строки отличий
      const localSectionRows = field('auth-side-local-sections').querySelectorAll('.auth-side-section');
      const changedRow = notNull(localSectionRows[0] as HTMLElement | null);
      expect(changedRow.classList.contains('auth-side-section-changed')).toBe(true);
      expect(changedRow.querySelector('.auth-side-section-name')?.textContent).toBe('Расписание');
      expect(changedRow.querySelector('.auth-side-section-count')?.textContent).toBe('8');
      expect(changedRow.querySelector('.auth-side-section-note')?.textContent).toBe('отличается');
      expect(diffLines('local')).toEqual([
        '«item6» — только здесь',
        '«item7» — только здесь',
        '«item8» — только здесь',
      ]);

      // Карточка облака — свои записи, без сокращения: четыре, а не три и «и ещё 1»
      const cloudSectionRows = field('auth-side-cloud-sections').querySelectorAll('.auth-side-section');
      const cloudRow = notNull(cloudSectionRows[0] as HTMLElement | null);
      expect(cloudRow.querySelector('.auth-side-section-count')?.textContent).toBe('9');
      expect(diffLines('cloud')).toEqual([
        '«extra1» — только здесь',
        '«extra2» — только здесь',
        '«extra3» — только здесь',
        '«extra4» — только здесь',
      ]);

      // Раздел с одинаковыми данными («Задачи») не показывается ни на одной карточке
      expect(localSectionRows.length).toBe(1);
      expect(cloudSectionRows.length).toBe(1);
      expect(field('auth-side-local-sections').textContent).not.toContain('Задачи');
      expect(field('auth-side-cloud-sections').textContent).not.toContain('Задачи');

      dialog.close();
      await q;
    });

    it('only differing sections are listed, in the order of sections, on both cards', async () => {
      const now = new Date(2026, 11, 22, 12, 0, 0);
      // Расписание и покупки равны; различаются задачи (по записи) и ежедневные задачи (пусто там / есть здесь).
      const local = new Map<string, string>([
        ['day-schedule', '[{"icon":"🌅","title":"встать","time":"09:00"}]'],
        ['todo-list', '[{"check":true,"title":"Позвонить маме"}]'],
        ['daily-list', '[{"check":false,"title":"Зарядка"}]'],
        ['shopping-list', '[{"name":"огурцы","count":2,"unit":"кг","check":false}]'],
      ]);
      const cloud = new Map<string, string>([
        ['day-schedule', '[{"icon":"🌅","title":"встать","time":"09:00"}]'],
        ['todo-list', '[{"check":false,"title":"Позвонить маме"}]'],
        ['daily-list', '[]'],
        ['shopping-list', '[{"name":"огурцы","count":2,"unit":"кг","check":false}]'],
      ]);
      const sections = [
        { key: 'day-schedule', label: 'Расписание' },
        { key: 'todo-list', label: 'Задачи' },
        { key: 'daily-list', label: 'Ежедневные задачи' },
        { key: 'shopping-list', label: 'Покупки' },
      ];

      const info = describeSyncConflict([], sections, local, cloud, null, null, now);
      const q = view.askConflict(info);

      function names(side: 'local' | 'cloud'): string[] {
        return [...field(`auth-side-${side}-sections`).querySelectorAll('.auth-side-section-name')]
          .map((name) => name.textContent);
      }
      expect(names('local')).toEqual(['Задачи', 'Ежедневные задачи']);
      expect(names('cloud')).toEqual(['Задачи', 'Ежедневные задачи']);
      // Каждая показанная строка — изменившийся раздел: с пометкой и списком отличий
      for (const side of ['local', 'cloud'] as const) {
        const rows = [...field(`auth-side-${side}-sections`).querySelectorAll('.auth-side-section')];
        for (const row of rows) {
          expect(row.classList.contains('auth-side-section-changed')).toBe(true);
          expect(row.querySelector('.auth-side-section-note')?.textContent).toBe('отличается');
          expect(row.querySelector('.auth-side-diffs')).not.toBeNull();
        }
      }
      expect(diffLines('local', 0)).toEqual(['«Позвонить маме» — в браузере выполнена, в облаке не выполнена']);
      expect(diffLines('local', 1)).toEqual(['«Зарядка» — только здесь']);
      // На стороне облака сказать нечего — строка получает общее пояснение, а не пустой список
      expect(diffLines('cloud', 1)).toEqual([NO_VISIBLE_DIFFERENCE]);

      dialog.close();
      await q;
    });

    it('a record with the same name but different details is described on both cards, this side first', async () => {
      const now = new Date(2026, 11, 22, 12, 0, 0);
      const local = new Map<string, string>([
        ['todo-list', '[{"check":true,"title":"Позвонить маме"},{"check":false,"title":"Полить цветы"}]'],
        ['shopping-list', '[{"name":"огурцы","count":2,"unit":"кг","check":false}]'],
      ]);
      const cloud = new Map<string, string>([
        ['todo-list', '[{"check":false,"title":"Позвонить маме"}]'],
        ['shopping-list', '[{"name":"огурцы","count":1,"unit":"кг","check":true}]'],
      ]);
      const sections = [
        { key: 'todo-list', label: 'Задачи' },
        { key: 'shopping-list', label: 'Покупки' },
      ];

      const info = describeSyncConflict([], sections, local, cloud, null, null, now);
      const q = view.askConflict(info);

      expect(diffLines('local', 0)).toEqual([
        '«Полить цветы» — только здесь',
        '«Позвонить маме» — в браузере выполнена, в облаке не выполнена',
      ]);
      expect(diffLines('cloud', 0)).toEqual([
        '«Позвонить маме» — в облаке не выполнена, в браузере выполнена',
      ]);
      expect(diffLines('local', 1)).toEqual(['«огурцы» — в браузере 2 кг, в облаке 1 кг, куплено']);
      expect(diffLines('cloud', 1)).toEqual(['«огурцы» — в облаке 1 кг, куплено, в браузере 2 кг']);

      dialog.close();
      await q;
    });

    it('a section that differs only in order gets the common explanation on both cards', async () => {
      const now = new Date(2026, 11, 22, 12, 0, 0);
      const local = new Map<string, string>([
        ['todo-list', '[{"check":false,"title":"a"},{"check":false,"title":"b"}]'],
        ['shopping-list', '[]'],
      ]);
      const cloud = new Map<string, string>([
        ['todo-list', '[{"check":false,"title":"b"},{"check":false,"title":"a"}]'],
        ['shopping-list', '[]'],
      ]);
      const sections = [{ key: 'todo-list', label: 'Задачи' }];

      const info = describeSyncConflict([], sections, local, cloud, null, null, now);
      const q = view.askConflict(info);

      expect(diffLines('local')).toEqual([NO_VISIBLE_DIFFERENCE]);
      expect(diffLines('cloud')).toEqual([NO_VISIBLE_DIFFERENCE]);

      dialog.close();
      await q;
    });

    it('open("conflict") without info shows neutral state: times hidden, no badge, no primary, no rows', async () => {
      view.open('conflict');

      expect(field('auth-conflict').hidden).toBe(false);
      expect(field('auth-side-local-time').hidden).toBe(true);
      expect(field('auth-side-cloud-time').hidden).toBe(true);
      expect(field('auth-side-local-badge').hidden).toBe(true);
      expect(field('auth-side-cloud-badge').hidden).toBe(true);
      expect(field('auth-conflict-local').classList.contains('auth-button-primary')).toBe(false);
      expect(field('auth-conflict-cloud').classList.contains('auth-button-primary')).toBe(false);
      expect(field('auth-side-local-sections').children.length).toBe(0);
      expect(field('auth-side-cloud-sections').children.length).toBe(0);

      view.close();
    });
  });

  it('status updates while signed out do not show the indicator', () => {
    view.setStatus('error');

    expect(accountStatus.hidden).toBe(true);
    expect(element('account-status-toggle', HTMLButtonElement).getAttribute('aria-label')).toBe('');
  });

  describe('conflict — задачи в строках раздела', () => {
    function makeTaskConflictInfo(): SyncConflictInfo {
      const now = new Date(2026, 11, 22, 12, 0, 0);
      const local = new Map<string, string>([
        ['day-schedule', '[{"icon":"🌅","title":"встать","time":"09:00"}]'],
        ['todo-list', '[{"check":false,"title":"Купить молоко"},{"check":true,"title":"Позвонить врачу"}]'],
        ['daily-list', '[]'],
        ['shopping-list', ''],
      ]);
      const cloud = new Map<string, string>([
        ['day-schedule', '[{"icon":"🚿","title":"душ","time":"08:00"}]'],
        ['todo-list', '[{"check":false,"title":"Позвонить врачу"},{"check":true,"title":"Полить цветы"}]'],
        ['daily-list', '[]'],
        ['shopping-list', ''],
      ]);
      const sections: ConfigSection[] = [
        { key: 'day-schedule', label: 'Расписание' },
        { key: 'todo-list', label: 'Задачи', tasks: true },
        { key: 'daily-list', label: 'Ежедневные задачи' },
        { key: 'shopping-list', label: 'Покупки' },
      ];
      return describeSyncConflict([], sections, local, cloud, null, null, now);
    }

    it('a tasks section shows task rows with comparison markers on both cards', async () => {
      const info = makeTaskConflictInfo();
      view.askConflict(info);

      // === local card ===
      const localSections = field('auth-side-local-sections');
      const localSectionRows = Array.from(localSections.querySelectorAll('.auth-side-section'));
      const tasksRowLocal = notNull(localSectionRows.find((row) => row.querySelector('.auth-side-section-name')?.textContent === 'Задачи') as HTMLElement | null);

      expect(tasksRowLocal.classList.contains('auth-side-section-changed')).toBe(true);
      expect(tasksRowLocal.querySelector('.auth-side-section-count')?.textContent).toBe('2');
      expect(tasksRowLocal.querySelector('.auth-side-section-note')?.textContent).toBe('отличается');

      // ul.auth-tasks exists, ul.auth-side-diffs does not
      const tasksListLocal = tasksRowLocal.querySelector('ul.auth-tasks');
      expect(tasksListLocal).not.toBeNull();
      expect(tasksRowLocal.querySelector('.auth-side-diffs')).toBeNull();

      const taskRowsLocal = Array.from(tasksListLocal!.querySelectorAll('li.auth-task'));
      expect(taskRowsLocal.length).toBe(3);

      // [0] added: Купить молоко (local done:false)
      const r0l = taskRowsLocal[0] as HTMLElement;
      expect(r0l.dataset['kind']).toBe('added');
      expect(r0l.dataset['done']).toBe('false');
      expect(r0l.querySelector('.auth-task-marker')?.textContent).toBe('+');
      expect(r0l.querySelector('.auth-task-title')?.textContent).toBe('Купить молоко');
      expect(r0l.querySelector('.auth-task-note')?.textContent).toBe('есть только в браузере');
      expect(r0l.querySelector('.auth-task-check svg')).toBeNull();

      // [1] changed: Позвонить врачу (local done:true, cloud done:false)
      const r1l = taskRowsLocal[1] as HTMLElement;
      expect(r1l.dataset['kind']).toBe('changed');
      expect(r1l.dataset['done']).toBe('true');
      expect(r1l.querySelector('.auth-task-marker')?.textContent).toBe('~');
      expect(r1l.querySelector('.auth-task-title')?.textContent).toBe('Позвонить врачу');
      expect(r1l.querySelector('.auth-task-note')?.textContent).toBe('в браузере выполнена, в облаке не выполнена');
      expect(r1l.querySelector('.auth-task-check svg.icon')).not.toBeNull();

      // [2] removed: Полить цветы (cloud done:true)
      const r2l = taskRowsLocal[2] as HTMLElement;
      expect(r2l.dataset['kind']).toBe('removed');
      expect(r2l.dataset['done']).toBe('true');
      expect(r2l.querySelector('.auth-task-marker')?.textContent).toBe('\u2212');
      expect(r2l.querySelector('.auth-task-title')?.textContent).toBe('Полить цветы');
      expect(r2l.querySelector('.auth-task-note')?.textContent).toBe('есть только в облаке');
      expect(r2l.querySelector('.auth-task-check svg.icon')).not.toBeNull();

      // aria-hidden on marker and check
      for (const row of taskRowsLocal) {
        expect((row as HTMLElement).querySelector('.auth-task-marker')?.getAttribute('aria-hidden')).toBe('true');
        expect((row as HTMLElement).querySelector('.auth-task-check')?.getAttribute('aria-hidden')).toBe('true');
      }

      // === cloud card ===
      const cloudSections = field('auth-side-cloud-sections');
      const cloudSectionRows = Array.from(cloudSections.querySelectorAll('.auth-side-section'));
      const tasksRowCloud = notNull(cloudSectionRows.find((row) => row.querySelector('.auth-side-section-name')?.textContent === 'Задачи') as HTMLElement | null);

      const tasksListCloud = tasksRowCloud.querySelector('ul.auth-tasks');
      expect(tasksListCloud).not.toBeNull();
      expect(tasksRowCloud.querySelector('.auth-side-diffs')).toBeNull();

      const taskRowsCloud = Array.from(tasksListCloud!.querySelectorAll('li.auth-task'));
      expect(taskRowsCloud.length).toBe(3);

      // [0] removed: Купить молоко (local done:false)
      const r0c = taskRowsCloud[0] as HTMLElement;
      expect(r0c.dataset['kind']).toBe('removed');
      expect(r0c.dataset['done']).toBe('false');
      expect(r0c.querySelector('.auth-task-marker')?.textContent).toBe('\u2212');
      expect(r0c.querySelector('.auth-task-title')?.textContent).toBe('Купить молоко');
      expect(r0c.querySelector('.auth-task-note')?.textContent).toBe('есть только в браузере');
      expect(r0c.querySelector('.auth-task-check svg')).toBeNull();

      // [1] changed: Позвонить врачу (cloud done:false)
      const r1c = taskRowsCloud[1] as HTMLElement;
      expect(r1c.dataset['kind']).toBe('changed');
      expect(r1c.dataset['done']).toBe('false');
      expect(r1c.querySelector('.auth-task-marker')?.textContent).toBe('~');
      expect(r1c.querySelector('.auth-task-title')?.textContent).toBe('Позвонить врачу');
      expect(r1c.querySelector('.auth-task-note')?.textContent).toBe('в облаке не выполнена, в браузере выполнена');
      expect(r1c.querySelector('.auth-task-check svg')).toBeNull();

      // [2] added: Полить цветы (cloud done:true)
      const r2c = taskRowsCloud[2] as HTMLElement;
      expect(r2c.dataset['kind']).toBe('added');
      expect(r2c.dataset['done']).toBe('true');
      expect(r2c.querySelector('.auth-task-marker')?.textContent).toBe('+');
      expect(r2c.querySelector('.auth-task-title')?.textContent).toBe('Полить цветы');
      expect(r2c.querySelector('.auth-task-note')?.textContent).toBe('есть только в облаке');
      expect(r2c.querySelector('.auth-task-check svg.icon')).not.toBeNull();

      for (const row of taskRowsCloud) {
        expect((row as HTMLElement).querySelector('.auth-task-marker')?.getAttribute('aria-hidden')).toBe('true');
        expect((row as HTMLElement).querySelector('.auth-task-check')?.getAttribute('aria-hidden')).toBe('true');
      }
    });

    it('a section without tasks rows shows text diffs as before', async () => {
      const now = new Date(2026, 11, 22, 12, 0, 0);
      const local = new Map<string, string>([
        ['day-schedule', '[{"icon":"🌅","title":"встать","time":"09:00"}]'],
        ['todo-list', '[{"check":false,"title":"Купить молоко"},{"check":true,"title":"Позвонить врачу"}]'],
        ['daily-list', '[]'],
        ['shopping-list', ''],
      ]);
      const cloud = new Map<string, string>([
        ['day-schedule', '[{"icon":"🚿","title":"душ","time":"08:00"}]'],
        ['todo-list', '[{"check":false,"title":"Позвонить врачу"},{"check":true,"title":"Полить цветы"}]'],
        ['daily-list', '[]'],
        ['shopping-list', ''],
      ]);
      // Расписание — tasks не указан, значит текстовые отличия
      const sections: ConfigSection[] = [
        { key: 'day-schedule', label: 'Расписание' },
        { key: 'todo-list', label: 'Задачи', tasks: true },
      ];
      const info = describeSyncConflict([], sections, local, cloud, null, null, now);
      view.askConflict(info);

      // Расписание — без tasks, показывает ul.auth-side-diffs: в каждой карточке только свои записи
      const schedRows = field('auth-side-local-sections').querySelectorAll('.auth-side-section');
      const schedRow = notNull(schedRows[0] as HTMLElement | null);
      const diffsList = notNull(schedRow.querySelector('.auth-side-diffs'));
      expect(schedRow.querySelector('.auth-tasks')).toBeNull();
      expect(Array.from(diffsList.querySelectorAll('.auth-side-diff')).map((el) => el.textContent)).toEqual([
        '«09:00 встать» — только здесь',
      ]);
      const cloudSchedRow = notNull(field('auth-side-cloud-sections').querySelectorAll('.auth-side-section')[0] as HTMLElement | null);
      const cloudDiffs = notNull(cloudSchedRow.querySelector('.auth-side-diffs'));
      expect(Array.from(cloudDiffs.querySelectorAll('.auth-side-diff')).map((el) => el.textContent)).toEqual([
        '«08:00 душ» — только здесь',
      ]);

      // Задачи — с tasks, показывает ul.auth-tasks
      const taskRows = field('auth-side-local-sections').querySelectorAll('.auth-side-section');
      const taskRow = notNull(taskRows[1] as HTMLElement | null);
      const tasksList = taskRow.querySelector('.auth-tasks');
      expect(tasksList).not.toBeNull();
      expect(taskRow.querySelector('.auth-side-diffs')).toBeNull();
    });

    it('section row keeps its classes, name, count and note', async () => {
      const info = makeTaskConflictInfo();
      view.askConflict(info);

      const localSections = field('auth-side-local-sections');
      const sectionRows = Array.from(localSections.querySelectorAll('.auth-side-section'));
      const tasksRow = notNull(sectionRows.find((row) => row.querySelector('.auth-side-section-name')?.textContent === 'Задачи') as HTMLElement | null);

      expect(tasksRow.classList.contains('auth-side-section')).toBe(true);
      expect(tasksRow.classList.contains('auth-side-section-changed')).toBe(true);
      expect(tasksRow.querySelector('.auth-side-section-name')?.textContent).toBe('Задачи');
      expect(tasksRow.querySelector('.auth-side-section-count')?.textContent).toBe('2');
      expect(tasksRow.querySelector('.auth-side-section-note')?.textContent).toBe('отличается');
    });
  });
});
