import { createConfigApp } from './app/createConfigApp';
import { createScheduleApp } from './app/createScheduleApp';
import { createShoppingApp } from './app/createShoppingApp';
import { createTabsApp } from './app/createTabsApp';
import { createTodoApp } from './app/createTodoApp';
import { systemClock } from './services/clock';
import { createSystemConfirm } from './services/confirm';
import { createBrowserConfigFile } from './services/configFile';
import { createBrowserPageLocation } from './services/pageLocation';
import { createBrowserServiceWorkerRegistrar } from './services/serviceWorker';
import {
  createKeyValueStorage,
  createScheduleStorage,
  createShoppingStorage,
  createTodoStorage,
} from './services/storage';
import { createTicker } from './services/ticker';
import { createConfigView } from './ui/configView';
import { createDayScheduleView } from './ui/dayScheduleView';
import { createShoppingView } from './ui/shoppingView';
import type { TabDefinition } from './ui/tabs';
import { createTodoView } from './ui/todoView';

/**
 * Ключ совпадает с исходной страницей: сохранённое расписание подхватится на том же адресе.
 * Значение — JSON-массив записей {icon, title, time}.
 */
const SCHEDULE_STORAGE_KEY = 'day-schedule';

/** Ключ списка задач: JSON-массив объектов {check, title, dateStart, dateEnd}. */
const TODO_STORAGE_KEY = 'todo-list';

/** Ключ списка покупок: JSON-массив объектов {name, count, unit, check}. */
const SHOPPING_STORAGE_KEY = 'shopping-list';

/** Адрес service worker относительно страницы: кэширует оболочку приложения для работы без сети. */
const SERVICE_WORKER_URL = 'sw.js';

function getRequiredElement<T extends HTMLElement>(id: string, constructor: { new (): T }): T {
  const element = document.getElementById(id);
  if (!(element instanceof constructor)) {
    throw new Error(`Не найден элемент #${id}`);
  }
  return element;
}

const scheduleApp = createScheduleApp({
  input: getRequiredElement('input', HTMLTextAreaElement),
  storage: createScheduleStorage(SCHEDULE_STORAGE_KEY),
  clock: systemClock,
  ticker: createTicker(),
  view: createDayScheduleView({
    list: getRequiredElement('events', HTMLElement),
    issues: getRequiredElement('issues', HTMLElement),
    storageWarning: getRequiredElement('storage-warning', HTMLElement),
  }),
});

const todoApp = createTodoApp({
  input: getRequiredElement('todo-input', HTMLInputElement),
  addButton: getRequiredElement('todo-add', HTMLButtonElement),
  clearButton: getRequiredElement('todo-clear', HTMLButtonElement),
  list: getRequiredElement('todo-list', HTMLElement),
  storage: createTodoStorage(TODO_STORAGE_KEY),
  clock: systemClock,
  confirmDialog: createSystemConfirm(),
  view: createTodoView({
    list: getRequiredElement('todo-list', HTMLElement),
    storageWarning: getRequiredElement('todo-storage-warning', HTMLElement),
    clearButton: getRequiredElement('todo-clear', HTMLButtonElement),
  }),
});

const shoppingApp = createShoppingApp({
  input: getRequiredElement('shopping-input', HTMLTextAreaElement),
  list: getRequiredElement('shopping-list', HTMLElement),
  storage: createShoppingStorage(SHOPPING_STORAGE_KEY),
  view: createShoppingView({
    list: getRequiredElement('shopping-list', HTMLElement),
    issues: getRequiredElement('shopping-issues', HTMLElement),
    storageWarning: getRequiredElement('shopping-storage-warning', HTMLElement),
  }),
});

/**
 * Вкладки в порядке переключателя. Первая активна при загрузке, если в адресе
 * страницы не задана другая (?tab=todo); id вкладок — те, что попадают в адрес и заголовок.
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
    id: 'shopping',
    button: getRequiredElement('tab-shopping', HTMLButtonElement),
    panel: getRequiredElement('panel-shopping', HTMLElement),
  },
];

const tabsApp = createTabsApp({
  definitions: TAB_DEFINITIONS,
  location: createBrowserPageLocation(),
  onSwitch(id) {
    // Расписание обновляется по таймеру; при возврате на его вкладку обновляем сразу,
    // чтобы не ждать следующей границы минуты.
    if (id === 'schedule') {
      scheduleApp.refresh();
    }
    // Список покупок перечитывает хранилище при каждом открытии вкладки.
    if (id === 'shopping') {
      shoppingApp.refresh();
    }
  },
});

scheduleApp.start();
todoApp.start();
shoppingApp.start();

// Вкладка из адреса страницы открывается после запуска приложений вкладок:
// при переключении они получают уведомление, как при обычном переключении.
tabsApp.start();

createConfigApp({
  saveButton: getRequiredElement('config-save', HTMLButtonElement),
  loadButton: getRequiredElement('config-load', HTMLButtonElement),
  keys: [SCHEDULE_STORAGE_KEY, TODO_STORAGE_KEY, SHOPPING_STORAGE_KEY],
  storage: createKeyValueStorage(),
  file: createBrowserConfigFile(),
  clock: systemClock,
  confirmDialog: createSystemConfirm(),
  view: createConfigView({
    notice: getRequiredElement('config-notice', HTMLElement),
  }),
  // Загруженная конфигурация уже записана в хранилище: приложения вкладок
  // перечитывают его так же, как при открытии страницы, — активная вкладка сохраняется.
  onImported() {
    scheduleApp.stop();
    scheduleApp.start();
    todoApp.stop();
    todoApp.start();
    shoppingApp.stop();
    shoppingApp.start();
  },
}).start();

// Service worker кэширует оболочку приложения и отдаёт её без сети (PWA). Приложение
// работает и без него: старый браузер или страница, открытая файлом, — регистрация пропускается.
void createBrowserServiceWorkerRegistrar(SERVICE_WORKER_URL).register();
