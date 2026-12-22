/**
 * Представление аккаунта: кнопка и индикатор синхронизации в верхней строке и окно
 * (вход, регистрация, восстановление пароля, новый пароль, аккаунт, вопрос о данных).
 *
 * Представление только показывает и сообщает о действиях пользователя; запросы к аккаунту
 * выполняет приложение (app/createAuthApp.ts). Для ядра синхронизации оно же — CloudSyncView.
 * DOM строится только через createElement и textContent.
 */
import { syncStatusLabel } from '../domain/cloudSync';
import type { AuthUser, SyncStatus } from '../domain/types';
import type { CloudSyncView, SyncChoice } from './cloudSyncView';

/** Режим окна аккаунта. */
export type AuthMode = 'signin' | 'signup' | 'reset' | 'new-password' | 'account' | 'conflict';

/** Режимы с формой: их данные приложение отправляет в AuthService. */
export type AuthFormMode = 'signin' | 'signup' | 'reset' | 'new-password';

/** Отправленная форма: режим и значения полей; email без пробелов по краям. */
export interface AuthInput {
  readonly mode: AuthFormMode;
  readonly email: string;
  readonly password: string;
}

/** Сообщение под полями формы: info — успех, warning — ошибка. */
export interface AuthMessage {
  readonly kind: 'info' | 'warning';
  readonly text: string;
}

/** Описание поля пароля в режиме. */
interface PasswordSpec {
  readonly label: string;
  readonly autocomplete: string;
  readonly hint: string;
}

/** Как выглядит окно в режиме. */
export interface AuthModeSpec {
  readonly title: string;
  /** Пояснение под заголовком; пустая строка — без пояснения. */
  readonly intro: string;
  /** Режим формы; null — форма скрыта (показаны аккаунт или вопрос о данных). */
  readonly form: AuthFormMode | null;
  readonly email: boolean;
  readonly password: PasswordSpec | null;
  /** Ссылки перехода в другой режим: режим и подпись. */
  readonly links: readonly (readonly [AuthFormMode, string])[];
}

/** Надпись кнопки отправки по режиму формы. */
export const AUTH_SUBMIT_LABELS: Readonly<Record<AuthFormMode, string>> = {
  signin: 'Войти',
  signup: 'Создать аккаунт',
  reset: 'Отправить ссылку для сброса',
  'new-password': 'Сохранить новый пароль',
};

/** Надпись лоадера по режиму формы: окно ждёт ответа сервера на этот запрос. */
export const AUTH_BUSY_LABELS: Readonly<Record<AuthFormMode, string>> = {
  signin: 'Выполняем вход…',
  signup: 'Создаём аккаунт…',
  reset: 'Отправляем ссылку…',
  'new-password': 'Сохраняем пароль…',
};

/** Вид окна по режиму. */
export const AUTH_MODES: Readonly<Record<AuthMode, AuthModeSpec>> = {
  signin: {
    title: 'Вход',
    intro: '',
    form: 'signin',
    email: true,
    password: { label: 'Пароль', autocomplete: 'current-password', hint: '' },
    links: [
      ['signup', 'Регистрация'],
      ['reset', 'Забыли пароль?'],
    ],
  },
  signup: {
    title: 'Регистрация',
    intro: 'После входа данные браузера сохраняются в облако и доступны с других устройств.',
    form: 'signup',
    email: true,
    password: { label: 'Пароль', autocomplete: 'new-password', hint: 'Минимум 6 символов' },
    links: [['signin', 'Войти']],
  },
  reset: {
    title: 'Восстановление пароля',
    intro: 'Пришлём на адрес ссылку для выбора нового пароля.',
    form: 'reset',
    email: true,
    password: null,
    links: [['signin', 'Вернуться ко входу']],
  },
  'new-password': {
    title: 'Новый пароль',
    intro: 'Вы перешли по ссылке из письма. Придумайте новый пароль.',
    form: 'new-password',
    email: false,
    password: { label: 'Новый пароль', autocomplete: 'new-password', hint: 'Минимум 6 символов' },
    links: [],
  },
  account: {
    title: 'Аккаунт',
    intro: '',
    form: null,
    email: false,
    password: null,
    links: [],
  },
  conflict: {
    title: 'Данные различаются',
    intro: 'Данные в браузере и в облаке не совпадают. Что оставить?',
    form: null,
    email: false,
    password: null,
    links: [],
  },
};

/** Значок индикатора по статусу синхронизации; полный текст — в подсказке и для программ чтения с экрана. */
const STATUS_GLYPHS: Readonly<Record<SyncStatus, string>> = {
  idle: '☁',
  syncing: '⟳',
  synced: '✓',
  error: '⚠',
  offline: '⚠',
};

/** Элементы представления — корни из разметки страницы; прочие находятся по id внутри них. */
export interface AuthViewElements {
  /** Окно аккаунта: <dialog> с полями и кнопками. */
  readonly dialog: HTMLDialogElement;
  /** Кнопка аккаунта в верхней строке. */
  readonly accountButton: HTMLButtonElement;
  /** Индикатор статуса синхронизации рядом с кнопкой; в разметке имеет role="status". */
  readonly accountStatus: HTMLElement;
}

/** Представление аккаунта. */
export interface AuthView extends CloudSyncView {
  /** Открывает окно в режиме; открытое окно переключает на этот режим. */
  open(mode: AuthMode): void;
  close(): void;
  isOpen(): boolean;
  mode(): AuthMode;
  /** Блокирует кнопку отправки на время запроса и показывает лоадер — окно ждёт ответа сервера. */
  setBusy(busy: boolean): void;
  /** Показывает сообщение под полями формы; null прячет. */
  setFormMessage(message: AuthMessage | null): void;
  /** Нажата кнопка аккаунта в верхней строке; возвращает функцию отписки. */
  onOpen(listener: () => void): () => void;
  /** Отправлена форма; возвращает функцию отписки. */
  onSubmit(listener: (input: AuthInput) => void): () => void;
  /** Нажата кнопка «Выйти»; возвращает функцию отписки. */
  onSignOut(listener: () => void): () => void;
  /** Нажата кнопка «Повторить»; возвращает функцию отписки. */
  onRetry(listener: () => void): () => void;
}

/** Находит элемент внутри root; ошибка — если разметка страницы не согласована с представлением. */
function required<T extends Element>(root: ParentNode, selector: string, constructor: { new (): T }): T {
  const element = root.querySelector(selector);
  if (!(element instanceof constructor)) {
    throw new Error(`Не найден элемент ${selector}`);
  }
  return element;
}

/** Создаёт представление аккаунта из элементов страницы. */
export function createAuthView(elements: AuthViewElements): AuthView {
  const { dialog, accountButton, accountStatus } = elements;
  const accountEmail = required(accountButton, '#account-email', HTMLElement);
  const statusIcon = required(accountStatus, '#account-status-icon', HTMLElement);
  const statusLabel = required(accountStatus, '#account-status-label', HTMLElement);
  const title = required(dialog, '#auth-title', HTMLElement);
  const intro = required(dialog, '#auth-intro', HTMLElement);
  const form = required(dialog, '#auth-form', HTMLFormElement);
  const emailField = required(dialog, '#auth-email-field', HTMLElement);
  const emailInput = required(dialog, '#auth-email', HTMLInputElement);
  const passwordField = required(dialog, '#auth-password-field', HTMLElement);
  const passwordLabel = required(dialog, '#auth-password-label', HTMLElement);
  const passwordInput = required(dialog, '#auth-password', HTMLInputElement);
  const passwordToggle = required(dialog, '#auth-password-toggle', HTMLButtonElement);
  const passwordHint = required(dialog, '#auth-password-hint', HTMLElement);
  const formMessage = required(dialog, '#auth-message', HTMLElement);
  const submit = required(dialog, '#auth-submit', HTMLButtonElement);
  const account = required(dialog, '#auth-account', HTMLElement);
  const accountEmailText = required(dialog, '#auth-account-email', HTMLElement);
  const accountStatusText = required(dialog, '#auth-account-status', HTMLElement);
  const accountError = required(dialog, '#auth-account-error', HTMLElement);
  const retry = required(dialog, '#auth-retry', HTMLButtonElement);
  const signOut = required(dialog, '#auth-signout', HTMLButtonElement);
  const conflict = required(dialog, '#auth-conflict', HTMLElement);
  const conflictCloud = required(dialog, '#auth-conflict-cloud', HTMLButtonElement);
  const conflictLocal = required(dialog, '#auth-conflict-local', HTMLButtonElement);
  const links = required(dialog, '#auth-links', HTMLElement);
  const loading = required(dialog, '#auth-loading', HTMLElement);
  const loadingText = required(dialog, '#auth-loading-text', HTMLElement);
  const closeButton = required(dialog, '#auth-close', HTMLButtonElement);

  let user: AuthUser | null = null;
  let status: SyncStatus = 'idle';
  let syncError: string | null = null;
  let mode: AuthMode = 'signin';
  let busy = false;
  let pendingConflict: ((choice: SyncChoice | null) => void) | null = null;

  const openListeners = new Set<() => void>();
  const submitListeners = new Set<(input: AuthInput) => void>();
  const signOutListeners = new Set<() => void>();
  const retryListeners = new Set<() => void>();

  /** Отвечает на отложенный вопрос о данных, если он ждёт ответа. */
  function resolveConflict(choice: SyncChoice | null): void {
    const resolve = pendingConflict;
    pendingConflict = null;
    if (resolve !== null) {
      resolve(choice);
    }
  }

  /**
   * Блокирует кнопку отправки на время запроса и показывает лоадер — окно ждёт ответа
   * сервера; надпись лоадера называет действие режима формы. Пока идёт запрос, окно
   * можно закрыть — кнопка закрытия выше лоадера.
   */
  function setBusy(value: boolean): void {
    busy = value;
    submit.disabled = value;
    const formMode = AUTH_MODES[mode].form;
    loadingText.textContent = value && formMode !== null ? AUTH_BUSY_LABELS[formMode] : '';
    loading.hidden = !value;
    dialog.setAttribute('aria-busy', String(value));
  }

  function setFormMessage(message: AuthMessage | null): void {
    formMessage.textContent = message?.text ?? '';
    formMessage.className = message === null ? 'auth-message' : `auth-message auth-message-${message.kind}`;
    formMessage.hidden = message === null;
  }

  /**
   * Показывает или прячет пароль в поле («глазок»): тип поля, состояние кнопки и её имя —
   * действие, которое она выполнит. Состояние и значок читаются из aria-pressed.
   */
  function setPasswordVisible(visible: boolean): void {
    passwordInput.type = visible ? 'text' : 'password';
    passwordToggle.setAttribute('aria-pressed', String(visible));
    const label = visible ? 'Скрыть пароль' : 'Показать пароль';
    passwordToggle.setAttribute('aria-label', label);
    passwordToggle.title = label;
  }

  /**
   * Показывает статус синхронизации: значок у кнопки, полный текст — в подсказке;
   * для ошибки он уточняется сообщением, для отсутствия сети хватает подписи статуса.
   */
  function renderStatus(): void {
    const text = user === null ? '' : status === 'error' && syncError !== null ? syncError : syncStatusLabel(status);
    statusIcon.textContent = user === null ? '' : (STATUS_GLYPHS[status] ?? '');
    statusLabel.textContent = text;
    accountStatus.hidden = user === null;
    accountStatus.dataset['status'] = status;
    accountStatus.title = text;
    retry.hidden = syncError === null;
    accountStatusText.textContent = syncStatusLabel(status);
    accountError.textContent = syncError ?? '';
    accountError.hidden = syncError === null;
  }

  /** Показывает адрес email у значка аккаунта; без входа — «Войти». */
  function renderButton(): void {
    if (user === null) {
      accountEmail.textContent = AUTH_SUBMIT_LABELS.signin;
      accountButton.setAttribute('aria-label', AUTH_SUBMIT_LABELS.signin);
      accountButton.title = AUTH_SUBMIT_LABELS.signin;
      return;
    }
    accountEmail.textContent = user.email;
    accountButton.setAttribute('aria-label', `Аккаунт: ${user.email}`);
    // Подсказка показывает адрес полностью, даже если на кнопке он обрезан многоточием.
    accountButton.title = `Аккаунт: ${user.email}`;
  }

  /** Показывает режим окна: заголовок, поля, кнопку, ссылки. */
  function renderMode(next: AuthMode): void {
    mode = next;
    const spec = AUTH_MODES[next];
    dialog.dataset['mode'] = next;
    title.textContent = spec.title;
    intro.textContent = spec.intro;
    form.hidden = spec.form === null;
    account.hidden = next !== 'account';
    conflict.hidden = next !== 'conflict';
    emailField.hidden = !spec.email;
    passwordField.hidden = spec.password === null;

    if (spec.form !== null) {
      submit.textContent = AUTH_SUBMIT_LABELS[spec.form];
    }
    if (spec.password !== null) {
      passwordLabel.textContent = spec.password.label;
      passwordInput.setAttribute('autocomplete', spec.password.autocomplete);
      passwordHint.textContent = spec.password.hint;
    }
    // Пароль не остаётся в поле — и показанным оно не остаётся: новый вводят скрытым.
    passwordInput.value = '';
    setPasswordVisible(false);

    const linkButtons = spec.links.map(([target, label]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'auth-link';
      button.textContent = label;
      button.addEventListener('click', () => {
        open(target);
      });
      return button;
    });
    links.replaceChildren(...linkButtons);
    links.hidden = linkButtons.length === 0;

    setBusy(false);
    setFormMessage(null);
    if (next === 'account') {
      accountEmailText.textContent = user?.email ?? '';
    }
  }

  /** Куда переходит фокус при открытии: первое видимое поле, иначе первая кнопка. */
  function focusFirst(): void {
    if (!emailField.hidden) {
      emailInput.focus();
    } else if (!passwordField.hidden) {
      passwordInput.focus();
    } else if (mode === 'conflict') {
      conflictCloud.focus();
    } else {
      closeButton.focus();
    }
  }

  /** Окно закрыто — любым способом: пароль не остаётся в поле (и скрыт), вопрос без ответа снят. */
  function handleClose(): void {
    passwordInput.value = '';
    setPasswordVisible(false);
    setBusy(false);
    resolveConflict(null);
  }

  function close(): void {
    if (!dialog.open) {
      return;
    }
    if (typeof dialog.close === 'function') {
      dialog.close();
    } else {
      // Браузер без метода close: окно открыто атрибутом open.
      dialog.removeAttribute('open');
      handleClose();
    }
  }

  function open(next: AuthMode): void {
    // Уход от вопроса о данных закрывает его без ответа; сам вопрос открывается заново.
    if (next !== 'conflict') {
      resolveConflict(null);
    }
    const wasOpen = dialog.open;
    renderMode(next);
    if (!wasOpen) {
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    }
    focusFirst();
  }

  function choose(choice: SyncChoice): void {
    resolveConflict(choice);
    close();
  }

  accountButton.addEventListener('click', () => {
    for (const listener of openListeners) {
      listener();
    }
  });
  closeButton.addEventListener('click', () => {
    close();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const formMode = AUTH_MODES[mode].form;
    if (formMode === null || busy) {
      return;
    }
    const input: AuthInput = { mode: formMode, email: emailInput.value.trim(), password: passwordInput.value };
    // Пароль не остаётся в поле: при ошибке его вводят заново — с тем же выбором «показывать»,
    // который сделал пользователь.
    passwordInput.value = '';
    for (const listener of submitListeners) {
      listener(input);
    }
  });
  // «Глазок»: показывает введённый пароль или прячет его. Состояние — в aria-pressed, имя кнопки —
  // действие, которое она выполнит.
  passwordToggle.addEventListener('click', (event) => {
    setPasswordVisible(passwordInput.type === 'password');
    // Клик мышью или пальцем переводит фокус на кнопку и убирает клавиатуру на телефоне —
    // фокус возвращается в поле, ввод продолжается. Активация с клавиатуры (Enter, пробел)
    // фокус оставляет на кнопке: обход Tab не начинается заново.
    if (event.detail > 0) {
      passwordInput.focus();
    }
  });
  // Нажатие кнопки мышью не уводит фокус из поля — каретка и клавиатура на месте.
  passwordToggle.addEventListener('mousedown', (event) => {
    event.preventDefault();
  });
  // Клик по фону закрывает окно: его ловит сам dialog, содержимое закрывает внутренний блок.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) {
      close();
    }
  });
  dialog.addEventListener('close', () => {
    handleClose();
  });
  conflictCloud.addEventListener('click', () => {
    choose('cloud');
  });
  conflictLocal.addEventListener('click', () => {
    choose('local');
  });
  signOut.addEventListener('click', () => {
    for (const listener of signOutListeners) {
      listener();
    }
  });
  retry.addEventListener('click', () => {
    for (const listener of retryListeners) {
      listener();
    }
  });

  renderButton();
  renderStatus();
  renderMode('signin');

  return {
    open,
    close,
    isOpen: () => dialog.open,
    mode: () => mode,
    setBusy,
    setFormMessage,

    setAccount(next: AuthUser | null) {
      user = next;
      renderButton();
      renderStatus();
      if (mode === 'account') {
        accountEmailText.textContent = next?.email ?? '';
      }
    },
    setStatus(next: SyncStatus) {
      status = next;
      renderStatus();
    },
    setError(message: string | null) {
      syncError = message;
      renderStatus();
    },
    askConflict() {
      // Прежний вопрос, если он ещё ждёт, снимается: задать можно только один.
      resolveConflict(null);
      return new Promise<SyncChoice | null>((resolve) => {
        pendingConflict = resolve;
        open('conflict');
      });
    },

    onOpen(listener) {
      openListeners.add(listener);
      return () => {
        openListeners.delete(listener);
      };
    },
    onSubmit(listener) {
      submitListeners.add(listener);
      return () => {
        submitListeners.delete(listener);
      };
    },
    onSignOut(listener) {
      signOutListeners.add(listener);
      return () => {
        signOutListeners.delete(listener);
      };
    },
    onRetry(listener) {
      retryListeners.add(listener);
      return () => {
        retryListeners.delete(listener);
      };
    },
  };
}
