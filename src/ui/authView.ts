/**
 * Представление аккаунта: кнопка аккаунта с меню и индикатор синхронизации в верхней строке,
 * окно (вход, регистрация, восстановление пароля, новый пароль и его сохранение, вопрос о данных).
 *
 * Кнопка аккаунта открывает меню — всплывающий блок с действиями: «Войти» (без входа),
 * «Повторить» (при ошибке синхронизации), «Настроить вкладки», «Версии данных» и «Выйти» (после входа).
 * Без входа кнопка показывает значок пользователя и слово «Войти», после входа — аватар с первой
 * буквой адреса; полный адрес — в подсказке кнопки и над пунктами меню.
 * Нажатие на значок индикатора открывает всплывающий блок с полным текстом статуса.
 *
 * Представление только показывает и сообщает о действиях пользователя; запросы к аккаунту
 * выполняет приложение (app/createAuthApp.ts). Для ядра синхронизации оно же — CloudSyncView.
 * DOM строится только через createElement и textContent.
 */
import { syncStatusLabel } from '../domain/cloudSync';
import type { SyncConflictInfo } from '../domain/cloudSync';
import { NO_VISIBLE_DIFFERENCE, sectionDifferenceLines, taskDiffRows } from '../domain/dataOverview';
import type { DiffSide, SectionDifference, TaskDiffRow } from '../domain/dataOverview';
import { accountInitial } from '../domain/format';
import type { AuthUser, SyncStatus } from '../domain/types';
import type { CloudSyncView, SyncChoice } from './cloudSyncView';
import { createIcon } from './icons';
import type { IconName } from './icons';
import { createPopup } from './popup';

/** Режим окна аккаунта. */
export type AuthMode = 'signin' | 'signup' | 'reset' | 'new-password' | 'password-saved' | 'conflict';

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
  /**
   * Режим формы; null — формы нет: показан вопрос о данных либо итог действия — тогда в форме
   * остаётся одно сообщение, без полей и кнопки.
   */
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
    intro: 'Ссылка для выбора нового пароля появится в консоли сервера (и в data/outbox/).',
    form: 'reset',
    email: true,
    password: null,
    links: [['signin', 'Вернуться ко входу']],
  },
  'new-password': {
    title: 'Новый пароль',
    intro: 'Вы перешли по ссылке для восстановления пароля. Придумайте новый пароль.',
    form: 'new-password',
    email: false,
    password: { label: 'Новый пароль', autocomplete: 'new-password', hint: 'Минимум 6 символов' },
    links: [],
  },
  // Итог смены пароля: поле и кнопка не нужны, в окне остаётся сообщение приложения о сохранении.
  'password-saved': {
    title: 'Новый пароль',
    intro: '',
    form: null,
    email: false,
    password: null,
    links: [],
  },
  conflict: {
    title: 'Данные различаются',
    intro: 'Данные в браузере и в облаке не совпадают. Сверьте версии и выберите, какую оставить.',
    form: null,
    email: false,
    password: null,
    links: [],
  },
};

/** Иконка индикатора по статусу синхронизации; полный текст — во всплывающем блоке и для программ чтения с экрана. Имя иконки дублируется в data-icon. */
const STATUS_ICONS: Readonly<Record<SyncStatus, IconName>> = {
  idle: 'cloud',
  syncing: 'refresh-cw',
  synced: 'check',
  error: 'triangle-exclamation-point',
  offline: 'triangle-exclamation-point',
};

/** Элементы представления — корни из разметки страницы; прочие находятся по id внутри них. */
export interface AuthViewElements {
  /** Окно аккаунта: <dialog> с полями и кнопками. */
  readonly dialog: HTMLDialogElement;
  /** Кнопка аккаунта в верхней строке: открывает и закрывает меню. */
  readonly accountButton: HTMLButtonElement;
  /** Меню кнопки аккаунта — всплывающий блок рядом с кнопкой. */
  readonly accountMenu: HTMLElement;
  /**
   * Индикатор статуса синхронизации рядом с кнопкой: значок-кнопка, текст для программ чтения
   * с экрана (role="status") и всплывающий блок с полным текстом.
   */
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
  /** В меню выбрано «Настроить вкладки»; возвращает функцию отписки. */
  onConfigureTabs(listener: () => void): () => void;
  /** В меню выбрано «Версии данных»; возвращает функцию отписки. */
  onShowHistory(listener: () => void): () => void;
  /** Отправлена форма; возвращает функцию отписки. */
  onSubmit(listener: (input: AuthInput) => void): () => void;
  /** В меню выбрано «Выйти»; возвращает функцию отписки. */
  onSignOut(listener: () => void): () => void;
  /** В меню выбрано «Повторить»; возвращает функцию отписки. */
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
  const { dialog, accountButton, accountMenu, accountStatus } = elements;
  const accountEmail = required(accountButton, '#account-email', HTMLElement);
  const accountAvatar = required(accountButton, '#account-avatar', HTMLElement);
  const menuUser = required(accountMenu, '#account-menu-user', HTMLElement);
  const menuSignin = required(accountMenu, '#account-menu-signin', HTMLButtonElement);
  const menuRetry = required(accountMenu, '#account-menu-retry', HTMLButtonElement);
  const menuTabs = required(accountMenu, '#account-menu-tabs', HTMLButtonElement);
  const menuHistory = required(accountMenu, '#account-menu-history', HTMLButtonElement);
  const menuSignout = required(accountMenu, '#account-menu-signout', HTMLButtonElement);
  const statusToggle = required(accountStatus, '#account-status-toggle', HTMLButtonElement);
  const statusIcon = required(accountStatus, '#account-status-icon', HTMLElement);
  const statusLabel = required(accountStatus, '#account-status-label', HTMLElement);
  const statusPopupText = required(accountStatus, '#account-status-popup', HTMLElement);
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
  const conflict = required(dialog, '#auth-conflict', HTMLElement);
  const conflictCloud = required(dialog, '#auth-conflict-cloud', HTMLButtonElement);
  const conflictLocal = required(dialog, '#auth-conflict-local', HTMLButtonElement);
  const links = required(dialog, '#auth-links', HTMLElement);
  const loading = required(dialog, '#auth-loading', HTMLElement);
  const loadingText = required(dialog, '#auth-loading-text', HTMLElement);
  const closeButton = required(dialog, '#auth-close', HTMLButtonElement);
  const doc = dialog.ownerDocument;

  // Элементы конфликта
  const sideLocalBadge = required(dialog, '#auth-side-local-badge', HTMLElement);
  const sideLocalTime = required(dialog, '#auth-side-local-time', HTMLElement);
  const sideLocalSections = required(dialog, '#auth-side-local-sections', HTMLElement);
  const sideCloudBadge = required(dialog, '#auth-side-cloud-badge', HTMLElement);
  const sideCloudTime = required(dialog, '#auth-side-cloud-time', HTMLElement);
  const sideCloudSections = required(dialog, '#auth-side-cloud-sections', HTMLElement);

  let user: AuthUser | null = null;
  let status: SyncStatus = 'idle';
  let syncError: string | null = null;
  let mode: AuthMode = 'signin';
  let busy = false;
  let pendingConflict: ((choice: SyncChoice | null) => void) | null = null;
  let conflictInfo: SyncConflictInfo | null = null;

  // Кнопка аккаунта открывает и закрывает меню; клик мимо меню и Esc закрывают его.
  const menu = createPopup({ anchor: accountButton, popup: accountMenu });
  // Нажатие на значок открывает и закрывает полный текст статуса; без аккаунта индикатор скрыт —
  // нажатие ничего не открывает.
  const statusPopup = createPopup({ anchor: statusToggle, popup: statusPopupText }, { canOpen: () => user !== null });

  const configureTabsListeners = new Set<() => void>();
  const showHistoryListeners = new Set<() => void>();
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
   * действие, которое она выполнит. Состояние читается из aria-pressed; значок — открытый
   * глаз (пароль скрыт) или перечёркнутый (пароль виден).
   */
  function setPasswordVisible(visible: boolean): void {
    passwordInput.type = visible ? 'text' : 'password';
    passwordToggle.setAttribute('aria-pressed', String(visible));
    passwordToggle.replaceChildren(createIcon(doc, visible ? 'eye-off' : 'eye'));
    const label = visible ? 'Скрыть пароль' : 'Показать пароль';
    passwordToggle.setAttribute('aria-label', label);
    passwordToggle.title = label;
  }

  /** Полный текст статуса: при ошибке — её сообщение, иначе подпись статуса; без аккаунта — пусто. */
  function statusText(): string {
    if (user === null) {
      return '';
    }
    return status === 'error' && syncError !== null ? syncError : syncStatusLabel(status);
  }

  /** Показывает пункты меню по состоянию аккаунта: «Войти» — без входа, «Выйти» — после него, «Повторить» — при ошибке синхронизации. */
  function renderMenu(): void {
    menuUser.textContent = user?.email ?? '';
    menuUser.hidden = user === null;
    menuSignin.hidden = user !== null;
    menuRetry.hidden = user === null || syncError === null;
    menuSignout.hidden = user === null;
  }

  /**
   * Показывает статус синхронизации: значок у кнопки, полный текст — для программ чтения
   * с экрана и во всплывающем блоке, который открывает нажатие на значок; для ошибки текст
   * уточняется сообщением, для отсутствия сети хватает подписи статуса.
   */
  function renderStatus(): void {
    const text = statusText();
    const icon: IconName | null = user === null ? null : STATUS_ICONS[status];
    // Иконки нет без аккаунта (индикатор скрыт); иначе она одна внутри значка.
    statusIcon.replaceChildren(...(icon === null ? [] : [createIcon(doc, icon)]));
    statusIcon.dataset['icon'] = icon ?? '';
    statusLabel.textContent = text;
    statusToggle.setAttribute('aria-label', text);
    statusPopupText.textContent = text;
    statusPopupText.dataset['status'] = status;
    accountStatus.hidden = user === null;
    accountStatus.dataset['status'] = status;
    if (user === null) {
      // Индикатор скрыт — открытое всплывающее окно закрывается; иначе окно, если оно открыто,
      // уже показывает новый текст.
      statusPopup.hide();
    }
    renderMenu();
  }

  /**
   * Оформляет кнопку аккаунта: без входа — значок пользователя и «Войти», после входа —
   * аватар с первой буквой адреса (значок и текст скрыты стилем по data-account="in");
   * имя и подсказка называют действие или адрес.
   */
  function renderButton(): void {
    if (user === null) {
      accountButton.removeAttribute('data-account');
      accountAvatar.hidden = true;
      accountAvatar.textContent = '';
      accountEmail.textContent = AUTH_SUBMIT_LABELS.signin;
      accountButton.setAttribute('aria-label', AUTH_SUBMIT_LABELS.signin);
      accountButton.title = AUTH_SUBMIT_LABELS.signin;
      return;
    }
    accountButton.setAttribute('data-account', 'in');
    accountAvatar.textContent = accountInitial(user.email);
    accountAvatar.hidden = false;
    accountEmail.textContent = user.email;
    accountButton.setAttribute('aria-label', `Аккаунт: ${user.email}`);
    // Подсказка показывает адрес полностью: на кнопке его заменяет аватар.
    accountButton.title = `Аккаунт: ${user.email}`;
  }

  /**
   * Строит строку задачи в карточке одной стороны — как в сводке конфликтов git: пометка
   * сравнения («+» — задача есть только в этой версии, «−» — только в другой, «~» — отличается
   * отметка «выполнено»), кружок-отметка как у строки задачи на вкладке «Задачи» (у выполненной
   * заливается и носит галочку), название и пояснение.
   */
  function buildTaskRow(row: TaskDiffRow): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'auth-task';
    li.dataset['kind'] = row.kind;
    li.dataset['done'] = String(row.done);

    const marker = document.createElement('span');
    marker.className = 'auth-task-marker';
    marker.setAttribute('aria-hidden', 'true');
    marker.textContent = row.kind === 'added' ? '+' : row.kind === 'removed' ? '−' : '~';
    li.append(marker);

    const check = document.createElement('span');
    check.className = 'auth-task-check';
    check.setAttribute('aria-hidden', 'true');
    if (row.done) {
      check.append(createIcon(doc, 'check'));
    }
    li.append(check);

    const body = document.createElement('span');
    body.className = 'auth-task-body';
    const title = document.createElement('span');
    title.className = 'auth-task-title';
    title.textContent = row.title;
    const note = document.createElement('span');
    note.className = 'auth-task-note';
    note.textContent = row.note;
    body.append(title, note);
    li.append(body);

    return li;
  }

  /**
   * Строит строку отличающегося раздела в списке конфликтов: название, число записей
   * этой стороны, пометка «отличается» и список отличий. Раздел задач показывает строки-задачи
   * (taskDiffRows: пометка «+» / «−» / «~», кружок-отметка, название и пояснение); прочие разделы —
   * по строке на запись (sectionDifferenceLines) — все, без сокращения; когда видимых отличий нет, —
   * общее пояснение. Равные разделы в окно не попадают: описание конфликта их не содержит.
   */
  function buildSectionRow(diff: SectionDifference, side: DiffSide): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'auth-side-section auth-side-section-changed';

    const name = document.createElement('span');
    name.className = 'auth-side-section-name';
    name.textContent = diff.label;
    li.append(name);

    const count = document.createElement('span');
    count.className = 'auth-side-section-count';
    count.textContent = String(side === 'local' ? diff.localCount : diff.cloudCount);
    li.append(count);

    const note = document.createElement('span');
    note.className = 'auth-side-section-note';
    note.textContent = 'отличается';
    li.append(note);

    const list = document.createElement('ul');
    const taskRows = diff.tasks === undefined ? [] : taskDiffRows(diff.tasks, side);
    if (taskRows.length > 0) {
      list.className = 'auth-tasks';
      for (const row of taskRows) {
        list.append(buildTaskRow(row));
      }
    } else {
      const lines = sectionDifferenceLines(diff, side);
      list.className = 'auth-side-diffs';
      for (const text of lines.length > 0 ? lines : [NO_VISIBLE_DIFFERENCE]) {
        const line = document.createElement('li');
        line.className = 'auth-side-diff';
        line.textContent = text;
        list.append(line);
      }
    }
    li.append(list);

    return li;
  }

  /** Отрисовывает информацию о конфликте в окне: время изменения, свежая сторона, отличия по разделам. */
  function renderConflict(info: SyncConflictInfo): void {
    sideLocalTime.textContent = info.localTime;
    sideLocalTime.hidden = false;
    sideCloudTime.textContent = info.cloudTime;
    sideCloudTime.hidden = false;

    // Бейдж «Свежее»
    sideLocalBadge.hidden = info.newer !== 'local';
    sideCloudBadge.hidden = info.newer !== 'cloud';

    // Основная кнопка
    conflictLocal.classList.toggle('auth-button-primary', info.newer === 'local');
    conflictCloud.classList.toggle('auth-button-primary', info.newer === 'cloud');

    // Списки разделов: каждая карточка — свои записи
    sideLocalSections.replaceChildren();
    sideCloudSections.replaceChildren();
    for (const diff of info.sections) {
      sideLocalSections.append(buildSectionRow(diff, 'local'));
      sideCloudSections.append(buildSectionRow(diff, 'cloud'));
    }
  }

  /** Показывает режим окна: заголовок, поля, кнопку, ссылки. */
  function renderMode(next: AuthMode): void {
    mode = next;
    const spec = AUTH_MODES[next];
    dialog.dataset['mode'] = next;
    title.textContent = spec.title;
    intro.textContent = spec.intro;
    // Форма уступает место только вопросу о данных. В режиме итога (пароль сохранён) она остаётся:
    // сообщение — её элемент, а полей и кнопки в ней нет.
    form.hidden = next === 'conflict';
    conflict.hidden = next !== 'conflict';
    emailField.hidden = !spec.email;
    passwordField.hidden = spec.password === null;
    submit.hidden = spec.form === null;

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
  }

  /**
   * Куда переходит фокус при открытии: первое видимое поле, иначе первая кнопка режима —
   * выбора данных или закрытия (поле и кнопка отправки скрыты — фокус не должен теряться).
   */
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
    // Окно открывается поверх страницы: меню кнопки аккаунта и всплывающий текст статуса закрываются.
    menu.hide();
    statusPopup.hide();
    // Уход от вопроса о данных закрывает его без ответа; сам вопрос открывается заново.
    if (next !== 'conflict') {
      resolveConflict(null);
    }
    const wasOpen = dialog.open;
    renderMode(next);
    // Если конфликтный режим открыт с информацией — отрисовать её.
    if (next === 'conflict' && conflictInfo !== null) {
      renderConflict(conflictInfo);
    }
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

  /** Пункт меню выбран: меню закрывается, и выполняется действие пункта. */
  function chooseMenuItem(action: () => void): void {
    menu.hide();
    action();
  }

  menuSignin.addEventListener('click', () => {
    chooseMenuItem(() => {
      open('signin');
    });
  });
  menuRetry.addEventListener('click', () => {
    chooseMenuItem(() => {
      for (const listener of retryListeners) {
        listener();
      }
    });
  });
  menuTabs.addEventListener('click', () => {
    chooseMenuItem(() => {
      for (const listener of configureTabsListeners) {
        listener();
      }
    });
  });
  menuHistory.addEventListener('click', () => {
    chooseMenuItem(() => {
      for (const listener of showHistoryListeners) {
        listener();
      }
    });
  });
  menuSignout.addEventListener('click', () => {
    chooseMenuItem(() => {
      for (const listener of signOutListeners) {
        listener();
      }
    });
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
    },
    setStatus(next: SyncStatus) {
      status = next;
      renderStatus();
    },
    setError(message: string | null) {
      syncError = message;
      renderStatus();
    },
    askConflict(info: SyncConflictInfo) {
      conflictInfo = info;
      // Прежний вопрос, если он ещё ждёт, снимается: задать можно только один.
      resolveConflict(null);
      return new Promise<SyncChoice | null>((resolve) => {
        pendingConflict = resolve;
        open('conflict');
      });
    },

    onConfigureTabs(listener) {
      configureTabsListeners.add(listener);
      return () => {
        configureTabsListeners.delete(listener);
      };
    },
    onShowHistory(listener) {
      showHistoryListeners.add(listener);
      return () => {
        showHistoryListeners.delete(listener);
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
