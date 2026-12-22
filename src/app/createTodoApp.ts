import type { TodoItem } from '../domain/todo';
import {
  addTodo,
  parseTodos,
  pruneTodos,
  resetDailyTodos,
  serializeTodos,
  sortTodos,
  toggleTodo,
} from '../domain/todo';
import { msUntilNextDay } from '../domain/format';
import type { Clock } from '../services/clock';
import type { ConfirmDialog } from '../services/confirm';
import type { TodoStorage } from '../services/storage';
import type { Ticker } from '../services/ticker';
import type { VisibilitySource } from '../services/visibility';
import type { TodoView } from '../ui/todoView';
import { isToggleClick } from './toggleClick';

/** Вопрос, которым приложение переспрашивает перед удалением всех задач. */
export const CLEAR_CONFIRM_MESSAGE = 'Удалить все задачи? Отменить это действие будет нельзя.';

/** Вопрос перед удалением всех ежедневных задач. */
export const DAILY_CLEAR_CONFIRM_MESSAGE = 'Удалить все ежедневные задачи? Отменить это действие будет нельзя.';

/** Запас, чтобы сброс отметок пришёлся уже после полуночи, а не на границу суток. */
export const MIDNIGHT_GRACE_MS = 100;

/** Зависимости для создания приложения списка задач. */
export interface TodoAppDependencies {
  readonly input: HTMLInputElement;
  readonly addButton: HTMLButtonElement;
  /** Кнопка «Очистить всё»: удаляет все задачи после подтверждения. */
  readonly clearButton: HTMLButtonElement;
  /** Список задач; клики по строкам задач — по галочке, тексту или полям строки — обрабатываются делегированием. */
  readonly list: HTMLElement;
  readonly storage: TodoStorage;
  readonly clock: Clock;
  /** Диалог подтверждения удаления всех задач. */
  readonly confirmDialog: ConfirmDialog;
  readonly view: TodoView;
}

/** Зависимости для создания приложения ежедневных задач. */
export interface DailyTodoAppDependencies extends TodoAppDependencies {
  /** Ждёт полуночи: в новый день отметки сбрасываются, пока страница открыта. */
  readonly ticker: Ticker;
  /** По умолчанию — document. */
  readonly page?: VisibilitySource;
}

/** Приложение списка задач. */
export interface TodoApp {
  start(): void;
  stop(): void;
  /** Текущий список в порядке показа. */
  items(): readonly TodoItem[];
}

/** Приложение ежедневных задач. */
export interface DailyTodoApp extends TodoApp {
  /** Приводит список к текущему времени: сбрасывает отметки прошлого дня и заново ждёт полуночи. */
  refresh(): void;
}

/**
 * Правила списка задач — то, чем один список задач отличается от другого.
 * Текущее время приходит параметром now.
 */
interface TodoRules {
  /**
   * Приводит прочитанный из хранилища список к текущему моменту.
   * Возвращает тот же массив, если менять ничего не нужно, — тогда хранилище не переписывается.
   */
  restore(items: readonly TodoItem[], now: Date): readonly TodoItem[];
  /** Приводит список к текущему моменту во время работы приложения; тот же массив, если ничего не изменилось. */
  advance(items: readonly TodoItem[], now: Date): readonly TodoItem[];
  /** Вопрос перед удалением всех задач списка. */
  readonly clearMessage: string;
}

/** Обычные задачи: выполненные больше недели назад удаляются; сами по себе они не меняются. */
const TODO_RULES: TodoRules = {
  restore(items, now) {
    const kept = pruneTodos(items, now);
    return kept.length === items.length ? items : kept;
  },
  advance(items) {
    return items;
  },
  clearMessage: CLEAR_CONFIRM_MESSAGE,
};

/** Ежедневные задачи: отметка выполнения сбрасывается в новый день; сами задачи не удаляются. */
const DAILY_TODO_RULES: TodoRules = {
  restore: resetDailyTodos,
  advance: resetDailyTodos,
  clearMessage: DAILY_CLEAR_CONFIRM_MESSAGE,
};

/** Слежение за временем: таймер до полуночи и видимость страницы. */
interface TimeTracking {
  readonly ticker: Ticker;
  readonly page: VisibilitySource | undefined;
}

/** Создаёт приложение списка задач. */
export function createTodoApp(deps: TodoAppDependencies): TodoApp {
  return createTaskListApp(deps, TODO_RULES, null);
}

/**
 * Создаёт приложение ежедневных задач.
 *
 * Задачи ведутся как обычные, но отметка «выполнено» живёт до конца дня: в новый день
 * отметки сбрасываются и задачи снова ждут выполнения. Сброс происходит в 00:00, пока страница
 * открыта, при возврате на страницу, при открытии вкладки и при запуске — если страница
 * была закрыта в момент смены суток.
 */
export function createDailyTodoApp(deps: DailyTodoAppDependencies): DailyTodoApp {
  return createTaskListApp(deps, DAILY_TODO_RULES, { ticker: deps.ticker, page: deps.page });
}

function createTaskListApp(deps: TodoAppDependencies, rules: TodoRules, tracking: TimeTracking | null): DailyTodoApp {
  let started = false;
  let items: readonly TodoItem[] = [];
  let addButtonListener: (() => void) | null = null;
  let inputListener: ((event: KeyboardEvent) => void) | null = null;
  let listListener: ((event: Event) => void) | null = null;
  let clearButtonListener: (() => void) | null = null;
  let visibilityListener: (() => void) | null = null;

  function persist(): void {
    const saved = deps.storage.save(serializeTodos(items));
    deps.view.setStorageWarning(!saved);
  }

  function add(): boolean {
    const title = deps.input.value;
    if (title.trim() === '') {
      return false;
    }
    items = addTodo(items, title, deps.clock.now());
    deps.input.value = '';
    persist();
    deps.view.render(items);
    return true;
  }

  /** Удаляет все задачи — выполненные и невыполненные — после подтверждения. Пустой список не очищается. */
  function clearAll(): void {
    if (items.length === 0 || !deps.confirmDialog.confirm(rules.clearMessage)) {
      return;
    }
    items = [];
    persist();
    deps.view.render(items);
  }

  function toggle(target: TodoItem): void {
    const active = deps.list.ownerDocument.activeElement;
    const hadFocus = active !== null && deps.list.contains(active);
    const result = toggleTodo(items, target, deps.clock.now());
    if (result === null) {
      return;
    }
    items = result.items;
    persist();
    deps.view.render(items);
    if (hadFocus) {
      deps.view.focusCheck(result.item);
    }
  }

  /** Приводит список к текущему времени; если что-то изменилось — сохраняет и перерисовывает. */
  function advance(): void {
    const next = rules.advance(items, deps.clock.now());
    if (next === items) {
      return;
    }
    items = next;
    persist();
    deps.view.render(items);
  }

  /** Восстанавливает список из хранилища и приводит его к текущему времени по правилам списка. */
  function restore(): void {
    const saved = deps.storage.load();
    const parsed = saved === null ? null : parseTodos(saved);
    if (parsed === null) {
      items = [];
      return;
    }
    const sorted = sortTodos(parsed);
    items = rules.restore(sorted, deps.clock.now());
    if (items !== sorted) {
      persist();
    }
  }

  /** Ждёт ближайшей полуночи: в новый день отметки сбрасываются, пока страница открыта. */
  function followTime(): void {
    if (tracking === null) {
      return;
    }
    // Новое расписание заменяет прежнее — повторный вызов лишь сдвигает ожидание на следующую полночь.
    tracking.ticker.schedule(() => {
      app.refresh();
    }, msUntilNextDay(deps.clock.now(), MIDNIGHT_GRACE_MS));
  }

  const app: DailyTodoApp = {
    start() {
      if (started) {
        return;
      }
      started = true;

      restore();

      addButtonListener = () => {
        add();
      };
      deps.addButton.addEventListener('click', addButtonListener);

      inputListener = (event) => {
        if (event.key === 'Enter' && !event.isComposing) {
          event.preventDefault();
          add();
        }
      };
      deps.input.addEventListener('keydown', inputListener);

      listListener = (event) => {
        if (!isToggleClick(event, deps.list)) {
          return;
        }
        const target = deps.view.itemFor(event.target);
        if (target !== null) {
          toggle(target);
        }
      };
      deps.list.addEventListener('click', listListener);

      clearButtonListener = () => {
        clearAll();
      };
      deps.clearButton.addEventListener('click', clearButtonListener);

      if (tracking !== null) {
        // Страница могла спать в момент смены суток: вернувшись на неё, список проверяется сразу.
        const page = tracking.page ?? document;
        visibilityListener = () => {
          if (!page.hidden) {
            app.refresh();
          }
        };
        page.addEventListener('visibilitychange', visibilityListener);
        followTime();
      }

      deps.view.render(items);
    },
    stop() {
      if (!started) {
        return;
      }
      started = false;

      if (addButtonListener !== null) {
        deps.addButton.removeEventListener('click', addButtonListener);
        addButtonListener = null;
      }

      if (inputListener !== null) {
        deps.input.removeEventListener('keydown', inputListener);
        inputListener = null;
      }

      if (listListener !== null) {
        deps.list.removeEventListener('click', listListener);
        listListener = null;
      }

      if (clearButtonListener !== null) {
        deps.clearButton.removeEventListener('click', clearButtonListener);
        clearButtonListener = null;
      }

      if (visibilityListener !== null && tracking !== null) {
        (tracking.page ?? document).removeEventListener('visibilitychange', visibilityListener);
        visibilityListener = null;
      }

      tracking?.ticker.cancel();
    },
    refresh() {
      if (!started) {
        return;
      }
      advance();
      followTime();
    },
    items() {
      return items;
    },
  };

  return app;
}
