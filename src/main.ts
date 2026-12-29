import { createAuthApp } from './app/createAuthApp';
import { createAppearanceApp } from './app/createAppearanceApp';
import { createCloudSyncApp } from './app/createCloudSyncApp';
import { createConfigApp } from './app/createConfigApp';
import { createHistoryApp } from './app/createHistoryApp';
import { createScheduleApp } from './app/createScheduleApp';
import { createShoppingApp } from './app/createShoppingApp';
import { createTabsApp } from './app/createTabsApp';
import { createTabsSettingsApp } from './app/createTabsSettingsApp';
import { createDailyTodoApp, createTodoApp } from './app/createTodoApp';
import { createUndo } from './app/createUndo';
import { THEME_COLORS } from './domain/appearance';
import {
  createAppearanceStorage,
  createBrowserColorSchemeApplier,
  createMatchMediaColorSchemeSource,
} from './services/appearance';
import { createBrowserSessionStorage, createHttpAuthService } from './services/authService';
import { createSystemClipboard } from './services/clipboard';
import { systemClock } from './services/clock';
import { createSystemConfirm } from './services/confirm';
import { createBrowserConfigFile } from './services/configFile';
import { createHttpCloudConfigService } from './services/cloudConfigService';
import { REQUEST_TIMEOUT_MS } from './services/http';
import type { ConfigSection } from './domain/dataOverview';
import { createBrowserPageLocation } from './services/pageLocation';
import { createBrowserRecoveryLink } from './services/recoveryLink';
import { createBrowserServiceWorkerRegistrar } from './services/serviceWorker';
import {
  createHiddenTabsStorage,
  createHistoryStorage,
  createKeyValueStorage,
  createScheduleStorage,
  createShoppingStorage,
  createStorageChanges,
  createSyncAnchorStorage,
  createTabStorage,
  createTodoStorage,
  createTrackedStorage,
} from './services/storage';
import { createTicker } from './services/ticker';
import { createAuthView } from './ui/authView';
import { createConfigView } from './ui/configView';
import { createConfetti } from './ui/confetti';
import { createDayScheduleView } from './ui/dayScheduleView';
import { createDisclosure } from './ui/disclosure';
import { createHistoryView } from './ui/historyView';
import { createShoppingView } from './ui/shoppingView';
import { createServerNoticeView } from './ui/serverNoticeView';
import { createSyncProgressView } from './ui/syncProgressView';
import { createTabBadge } from './ui/tabBadge';
import type { TabDefinition } from './ui/tabs';
import { createTabsSettingsView } from './ui/tabsSettingsView';
import { createTodoView } from './ui/todoView';
import { mountIcons } from './ui/icons';
import { createToastView } from './ui/toastView';
import { createDomMotion } from './ui/motion';

/**
 * Ключ совпадает с исходной страницей: сохранённое расписание подхватится на том же адресе.
 * Значение — JSON-массив записей {icon, title, time}.
 */
const SCHEDULE_STORAGE_KEY = 'day-schedule';

/** Ключ списка задач: JSON-массив объектов {check, title, dateStart, dateEnd}. */
const TODO_STORAGE_KEY = 'todo-list';

/** Ключ списка ежедневных задач: записи того же вида, что у списка задач. */
const DAILY_STORAGE_KEY = 'daily-list';

/** Ключ списка покупок: JSON-массив объектов {name, count, unit, check}. */
const SHOPPING_STORAGE_KEY = 'shopping-list';


/** Ключ активной вкладки: id вкладки текстом — при следующем открытии страницы она откроется снова. */
const TAB_STORAGE_KEY = 'active-tab';

/** Ключ настройки темы: `system`, `dark` или `light` — настройка устройства, в файл и облако не входит. */
const THEME_STORAGE_KEY = 'theme';

/** Ключ списка скрытых вкладок: JSON-массив id вкладок, которые не показываются в переключателе. */
const HIDDEN_TABS_STORAGE_KEY = 'hidden-tabs';

/**
 * Ключи данных приложения: они входят в облачную конфигурацию и в файл конфигурации.
 * Ключ active-tab — состояние интерфейса, а не данные: в конфигурацию он не входит.
 */
const CONFIG_KEYS: readonly string[] = [SCHEDULE_STORAGE_KEY, TODO_STORAGE_KEY, DAILY_STORAGE_KEY, SHOPPING_STORAGE_KEY];

/**
 * Ключи файла конфигурации: данные приложения и скрытые вкладки. Скрытые вкладки — настройка
 * браузера: в файл они входят, в облако — нет, данные облака сравниваются и восстанавливаются без них.
 */
const FILE_KEYS: readonly string[] = [...CONFIG_KEYS, HIDDEN_TABS_STORAGE_KEY];

/**
 * Разделы данных с названиями: ими описываются версии в окне «Версии данных»
 * и отличия в вопросе о данных браузера и облака. tasks — раздел задач: в окне конфликта
 * его записи показываются строками-задачами, а не текстом.
 */
const CONFIG_SECTIONS: readonly ConfigSection[] = [
  { key: SCHEDULE_STORAGE_KEY, label: 'Расписание' },
  { key: TODO_STORAGE_KEY, label: 'Задачи', tasks: true },
  { key: DAILY_STORAGE_KEY, label: 'Ежедневные задачи', tasks: true },
  { key: SHOPPING_STORAGE_KEY, label: 'Покупки' },
];

/** Ключ истории данных: JSON со снимками и моментом последнего изменения данных браузера — пять версий для возврата. */
const HISTORY_STORAGE_KEY = 'data-history';

/** Ключ следа сверки с облаком: с какой версией облака данные браузера совпадали в последний раз. */
const SYNC_ANCHOR_STORAGE_KEY = 'cloud-sync-anchor';

/** Адрес service worker относительно страницы: кэширует оболочку приложения для работы без сети. */
const SERVICE_WORKER_URL = 'sw.js';

/** Адрес API локального сервера: относительный — тот же origin, что у страницы (localhost, адрес в сети, туннель). */
const API_URL = '/api';

/** Ключ сессии в localStorage: {token, expiresAt, user} — вход переживает перезагрузку страницы. */
const SESSION_STORAGE_KEY = 'home-flow-session';

/**
 * Ключ, под которым прежний облачный сервис хранил свою сессию. Его сессии локальному серверу
 * не подходят: ключ очищается при каждом запуске (идемпотентно), чтобы браузер не нёс лишнее.
 */
const LEGACY_SESSION_STORAGE_KEY = 'sb-othrgtwctiqpajoevqxn-auth-token';

/** Убирает сессию прежнего облачного сервиса; недоступное хранилище — не ошибка запуска. */
function removeLegacySession(): void {
  try {
    window.localStorage.removeItem(LEGACY_SESSION_STORAGE_KEY);
  } catch {
    // Хранилище недоступно: чистить нечего.
  }
}

/**
 * Сигнал «данные изменились»: наблюдаемое хранилище сообщает о каждой успешной записи по ключу.
 * По нему облачная синхронизация (app/createCloudSyncApp.ts) узнаёт об изменениях любой вкладки
 * и о загрузке конфигурации. Доступ к localStorage отложен до первой операции, как и прежде:
 * недоступное хранилище не ломает запуск страницы.
 */
const storageChanges = createStorageChanges();
const getStorage = (): Storage => createTrackedStorage(window.localStorage, storageChanges);

function getRequiredElement<T extends HTMLElement>(id: string, constructor: { new (): T }): T {
  const element = document.getElementById(id);
  if (!(element instanceof constructor)) {
    throw new Error(`Не найден элемент #${id}`);
  }
  return element;
}

/**
 * Иконки статической разметки plan.html: заглушки `<i data-lucide>` заменяются SVG
 * (ui/icons.ts). Иконки строк списков и меню представления строят сами.
 */
mountIcons(document);

/**
 * Тема страницы — светлая, тёмная или как в системе. Запускается раньше приложений вкладок:
 * палитра (`light-dark()` в styles.css) и цвет адресной строки ставятся до первой отрисовки.
 */
createAppearanceApp({
  storage: createAppearanceStorage(THEME_STORAGE_KEY, getStorage),
  source: createMatchMediaColorSchemeSource(),
  applier: createBrowserColorSchemeApplier(THEME_COLORS),
}).start();

/**
 * Тосты — короткие сообщения внизу экрана: о начале ближайшего события расписания,
 * позже — об отмене действий. Таймер скрытия — свой тикер.
 */
const toastView = createToastView(getRequiredElement('toasts', HTMLElement), { ticker: createTicker() });

/** Отмена последнего разрушающего действия в задачах и покупках — тостом с кнопкой «Отменить». */
const undo = createUndo(toastView, { ticker: createTicker() });

/** Хлопушка: салют конфетти из кнопки-отметки, когда задача отмечена выполненной, — общая для обоих списков задач. */
const confetti = createConfetti(document);

/** Анимации строк списков задач: выполненная задача плавно уезжает в конец списка, остальные — подъезжают на её место. */
const motion = createDomMotion(document);

/** Хранилище по нескольким ключам — общее для истории данных, конфигурации и облачной синхронизации. */
const keyValueStorage = createKeyValueStorage(getStorage);

/**
 * Версии данных — локальная история: пять снимков (10 минут, 1 час, 6 часов, 1 день и 3 дня назад),
 * к которым расписание, задачи и покупки можно вернуть из меню аккаунта («Версии данных»).
 * Приложение берёт снимок после каждой записи в хранилище и запускается раньше приложений вкладок,
 * чтобы заметить их первые записи. Только в браузере с поддержкой <dialog>: без окна история не ведётся.
 */
const historyDialog = document.getElementById('history-dialog');
const historyApp =
  historyDialog instanceof HTMLDialogElement
    ? createHistoryApp({
        keys: CONFIG_KEYS,
        storage: keyValueStorage,
        changes: storageChanges,
        history: createHistoryStorage(HISTORY_STORAGE_KEY, getStorage),
        clock: systemClock,
        ticker: createTicker(),
        view: createHistoryView({ dialog: historyDialog }, { sections: CONFIG_SECTIONS }),
        onRestored: restartTabApps,
        undo,
      })
    : null;
historyApp?.start();

const scheduleInput = getRequiredElement('input', HTMLTextAreaElement);
/**
 * Текст расписания скрыт под свёрнутым блоком «Изменить расписание»: клик по заголовку показывает
 * поле и переводит в него фокус. Пока блок не открыт, поле не занимает места; состояние блока
 * живёт в памяти (ui/disclosure.ts) — перезапуски приложений вкладок его не трогают.
 */
createDisclosure({
  toggle: getRequiredElement('schedule-editor-toggle', HTMLButtonElement),
  body: getRequiredElement('schedule-editor-body', HTMLElement),
  focusTarget: scheduleInput,
});

const scheduleApp = createScheduleApp({
  input: scheduleInput,
  storage: createScheduleStorage(SCHEDULE_STORAGE_KEY, getStorage),
  clock: systemClock,
  ticker: createTicker(),
  // Начало ближайшего события объявляется тостом — и когда открыта другая вкладка.
  toast: toastView,
  view: createDayScheduleView({
    list: getRequiredElement('events', HTMLElement),
    issues: getRequiredElement('issues', HTMLElement),
    storageWarning: getRequiredElement('storage-warning', HTMLElement),
    emptyState: getRequiredElement('events-empty', HTMLElement),
    pastSection: getRequiredElement('events-past', HTMLElement),
    pastToggle: getRequiredElement('events-past-toggle', HTMLButtonElement),
    pastList: getRequiredElement('events-past-list', HTMLElement),
  }),
});

const todoApp = createTodoApp({
  input: getRequiredElement('todo-input', HTMLInputElement),
  addButton: getRequiredElement('todo-add', HTMLButtonElement),
  clearButton: getRequiredElement('todo-clear', HTMLButtonElement),
  list: getRequiredElement('todo-list', HTMLElement),
  storage: createTodoStorage(TODO_STORAGE_KEY, getStorage),
  clock: systemClock,
  // Подпись возраста («2 часа назад») стареет без перерисовки списка — тикер ждёт ближайшей смены.
  ticker: createTicker(),
  confirmDialog: createSystemConfirm(),
  undo,
  // Счётчик невыполненных задач — кружок с числом в углу кнопки вкладки «Задачи».
  badge: createTabBadge(getRequiredElement('tab-todo', HTMLButtonElement)),
  // Задача выполнена — салют конфетти из нажатой кнопки-отметки.
  confetti,
  view: createTodoView(
    {
      list: getRequiredElement('todo-list', HTMLElement),
      storageWarning: getRequiredElement('todo-storage-warning', HTMLElement),
      clearButton: getRequiredElement('todo-clear', HTMLButtonElement),
      emptyState: getRequiredElement('todo-empty', HTMLElement),
    },
    { motion },
  ),
});

// Ежедневные задачи — тот же список без кнопки «Очистить всё»: список нельзя стереть разом.
const dailyApp = createDailyTodoApp({
  input: getRequiredElement('daily-input', HTMLInputElement),
  addButton: getRequiredElement('daily-add', HTMLButtonElement),
  list: getRequiredElement('daily-list', HTMLElement),
  storage: createTodoStorage(DAILY_STORAGE_KEY, getStorage),
  clock: systemClock,
  ticker: createTicker(),
  undo,
  // Выполненная ежедневная задача празднуется так же — салютом конфетти.
  confetti,
  view: createTodoView(
    {
      list: getRequiredElement('daily-list', HTMLElement),
      storageWarning: getRequiredElement('daily-storage-warning', HTMLElement),
      emptyState: getRequiredElement('daily-empty', HTMLElement),
    },
    { motion },
  ),
});

const shoppingInput = getRequiredElement('shopping-input', HTMLTextAreaElement);
/** Текст списка покупок скрыт под свёрнутым блоком «Изменить список» — так же, как текст расписания. */
const shoppingEditor = createDisclosure({
  toggle: getRequiredElement('shopping-editor-toggle', HTMLButtonElement),
  body: getRequiredElement('shopping-editor-body', HTMLElement),
  focusTarget: shoppingInput,
});

const shoppingApp = createShoppingApp({
  input: shoppingInput,
  list: getRequiredElement('shopping-list', HTMLElement),
  selectAllButton: getRequiredElement('shopping-select-all', HTMLButtonElement),
  copyButton: getRequiredElement('shopping-copy', HTMLButtonElement),
  storage: createShoppingStorage(SHOPPING_STORAGE_KEY, getStorage),
  clipboard: createSystemClipboard(),
  undo,
  // Поле скрыто под блоком «Изменить список»: фокус в поле (после удаления последнего продукта)
  // раскрывает блок.
  focusInput: () => shoppingEditor.expand({ focus: true }),
  view: createShoppingView({
    list: getRequiredElement('shopping-list', HTMLElement),
    selectAllButton: getRequiredElement('shopping-select-all', HTMLButtonElement),
    copyButton: getRequiredElement('shopping-copy', HTMLButtonElement),
    copyNotice: getRequiredElement('shopping-copy-notice', HTMLElement),
    issues: getRequiredElement('shopping-issues', HTMLElement),
    storageWarning: getRequiredElement('shopping-storage-warning', HTMLElement),
    emptyState: getRequiredElement('shopping-empty', HTMLElement),
  }),
});

/**
 * Вкладки в порядке переключателя. Первая активна при загрузке, если ни адрес страницы (?tab=todo),
 * ни запомненная при прошлом переключении вкладка не задают другую; id вкладок — те, что попадают
 * в адрес, в заголовок и в хранилище.
 */
const TAB_DEFINITIONS: readonly TabDefinition[] = [
  {
    id: 'schedule',
    button: getRequiredElement('tab-schedule', HTMLButtonElement),
    panel: getRequiredElement('panel-schedule', HTMLElement),
  },
  {
    id: 'todo',
    button: getRequiredElement('tab-todo', HTMLButtonElement),
    panel: getRequiredElement('panel-todo', HTMLElement),
  },
  {
    id: 'daily',
    button: getRequiredElement('tab-daily', HTMLButtonElement),
    panel: getRequiredElement('panel-daily', HTMLElement),
  },
  {
    id: 'shopping',
    button: getRequiredElement('tab-shopping', HTMLButtonElement),
    panel: getRequiredElement('panel-shopping', HTMLElement),
  },
];

const tabsApp = createTabsApp({
  definitions: TAB_DEFINITIONS,
  location: createBrowserPageLocation(),
  storage: createTabStorage(TAB_STORAGE_KEY, getStorage),
  hiddenTabs: createHiddenTabsStorage(HIDDEN_TABS_STORAGE_KEY, getStorage),
  onSwitch(id) {
    // Расписание обновляется по таймеру; при возврате на его вкладку обновляем сразу,
    // чтобы не ждать следующей границы минуты.
    if (id === 'schedule') {
      scheduleApp.refresh();
    }
    // Ежедневные задачи ждут полуночи по таймеру; при открытии вкладки смена суток
    // проверяется сразу — страница могла спать в этот момент.
    if (id === 'daily') {
      dailyApp.refresh();
    }
    // Список покупок перечитывает хранилище при каждом открытии вкладки.
    if (id === 'shopping') {
      shoppingApp.refresh();
    }
  },
});

scheduleApp.start();
todoApp.start();
dailyApp.start();
shoppingApp.start();

// Вкладка из адреса страницы или запомненная открывается после запуска приложений вкладок:
// при переключении они получают уведомление, как при обычном переключении.
tabsApp.start();

/**
 * Окно «Настроить вкладки» — пункт меню кнопки аккаунта: галочки скрывают вкладки переключателя.
 * Только в браузере с поддержкой <dialog>: иначе все вкладки остаются видимыми.
 */
const tabsSettingsDialog = document.getElementById('tabs-dialog');
const tabsSettingsApp =
  tabsSettingsDialog instanceof HTMLDialogElement
    ? createTabsSettingsApp({
        definitions: TAB_DEFINITIONS,
        tabs: tabsApp,
        view: createTabsSettingsView({ dialog: tabsSettingsDialog }),
      })
    : null;
tabsSettingsApp?.start();

/**
 * Перезапускает приложения вкладок: каждое перечитывает хранилище, как при открытии страницы.
 * Так данные, записанные в хранилище поверх приложений, — загруженная конфигурация из файла
 * или из облака (app/createCloudSyncApp.ts) — появляются во всех вкладках сразу,
 * не покидая текущей.
 * Его же вызывает приложение истории данных при восстановлении версии.
 */
function restartTabApps(): void {
  // Скрытые вкладки входят в файл конфигурации: переключатель перечитывает их из хранилища.
  tabsApp.refresh();
  scheduleApp.stop();
  scheduleApp.start();
  todoApp.stop();
  todoApp.start();
  dailyApp.stop();
  dailyApp.start();
  shoppingApp.stop();
  shoppingApp.start();
}

createConfigApp({
  saveButton: getRequiredElement('config-save', HTMLButtonElement),
  loadButton: getRequiredElement('config-load', HTMLButtonElement),
  keys: FILE_KEYS,
  storage: keyValueStorage,
  file: createBrowserConfigFile(),
  clock: systemClock,
  confirmDialog: createSystemConfirm(),
  view: createConfigView({
    notice: getRequiredElement('config-notice', HTMLElement),
  }),
  // Загруженная конфигурация уже записана в хранилище: приложения вкладок
  // перечитывают его так же, как при открытии страницы, — активная вкладка сохраняется.
  onImported: restartTabApps,
}).start();

/**
 * Аккаунт и облачная синхронизация — через локальный сервер (server/index.ts). Приложение всегда
 * работает с хранилищем браузера, сервер — его зеркало: без аккаунта и без сети всё работает как раньше.
 *
 * Ядро — createCloudSyncApp: сверяет данные браузера с сервером после входа и сохраняет изменения
 * с отсрочкой; окно и кнопка аккаунта — createAuthApp и ui/authView.ts; у обоих одно представление.
 * Только в браузере с поддержкой <dialog>: иначе приложение работает без аккаунта.
 */
function startAccountApps(): void {
  const dialog = document.getElementById('auth-dialog');
  if (!(dialog instanceof HTMLDialogElement)) {
    document.getElementById('account-button')?.setAttribute('hidden', '');
    document.getElementById('account-status')?.setAttribute('hidden', '');
    return;
  }
  removeLegacySession();

  // Сервисы локального сервера — реализации интерфейсов AuthService и CloudConfigService.
  // Запрос, не получивший ответ за REQUEST_TIMEOUT_MS, прерывается и считается сетевой ошибкой.
  // Страница открыта по ссылке восстановления (#recovery=…) — сессия из неё читается при создании сервиса.
  const recovery = createBrowserRecoveryLink().take();
  const authService = createHttpAuthService({
    storage: createBrowserSessionStorage(),
    apiUrl: API_URL,
    storageKey: SESSION_STORAGE_KEY,
    timeoutMs: REQUEST_TIMEOUT_MS,
    recovery,
  });
  const authView = createAuthView({
    dialog,
    accountButton: getRequiredElement('account-button', HTMLButtonElement),
    accountMenu: getRequiredElement('account-menu', HTMLElement),
    accountStatus: getRequiredElement('account-status', HTMLElement),
  });
  // Полоса синхронизации сверху страницы и извещение «база данных недоступна» — их показывает ядро
  // синхронизации (app/createCloudSyncApp.ts): полоса следует за статусом, извещение — не чаще раза в минуту.
  const serverNotice = createServerNoticeView(
    {
      notice: getRequiredElement('server-notice', HTMLElement),
      text: getRequiredElement('server-notice-text', HTMLElement),
      closeButton: getRequiredElement('server-notice-close', HTMLButtonElement),
    },
    { ticker: createTicker() },
  );
  const syncProgress = createSyncProgressView(getRequiredElement('sync-progress', HTMLElement), {
    ticker: createTicker(),
  });
  const cloudSyncApp = createCloudSyncApp({
    keys: CONFIG_KEYS,
    storage: keyValueStorage,
    changes: storageChanges,
    auth: authService,
    // Сервис конфигурации ходит с токеном сессии; ответ 401 удаляет её — подписанты получают signed-out.
    cloud: createHttpCloudConfigService({
      apiUrl: API_URL,
      token: () => authService.token(),
      onUnauthorized: () => authService.invalidate(),
      timeoutMs: REQUEST_TIMEOUT_MS,
    }),
    clock: systemClock,
    ticker: createTicker(),
    view: authView,
    progress: syncProgress,
    serverNotice,
    onApplied: restartTabApps,
    sections: CONFIG_SECTIONS,
    localModifiedAt: () => historyApp?.lastModifiedAt() ?? null,
    // След сверки: по нему расхождение, где изменилась только одна сторона, решается без вопроса.
    anchor: createSyncAnchorStorage(SYNC_ANCHOR_STORAGE_KEY, getStorage),
  });
  createAuthApp({
    auth: authService,
    view: authView,
    // Адрес страницы без параметров адреса и якоря: по нему ссылка восстановления возвращает в приложение.
    redirectUrl: `${window.location.origin}${window.location.pathname}`,
    retry: () => cloudSyncApp.retry(),
    // Пункт меню «Настроить вкладки» открывает окно настройки вкладок.
    configureTabs: () => tabsSettingsApp?.open(),
    // Пункт меню «Версии данных» открывает окно версий данных.
    showHistory: () => historyApp?.open(),
  }).start();
  cloudSyncApp.start();
}

startAccountApps();

// Service worker кэширует оболочку приложения и отдаёт её без сети (PWA). Приложение
// работает и без него: старый браузер или страница, открытая файлом, — регистрация пропускается.
void createBrowserServiceWorkerRegistrar(SERVICE_WORKER_URL).register();
