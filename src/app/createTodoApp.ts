import type { TodoItem } from '../domain/todo';
import {
  addTodo,
  moveTodo,
  msUntilCreatedAgoChanges,
  openTodoCount,
  parseTodos,
  pruneTodos,
  removeTodo,
  renameTodo,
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
import type { TabBadge } from '../ui/tabBadge';
import type { Confetti } from '../ui/confetti';
import type { TodoView } from '../ui/todoView';
import type { Undo } from './createUndo';
import { isToggleClick } from './toggleClick';

/** Вопрос, которым приложение переспрашивает перед удалением всех задач; удаление можно отменить из тоста. */
export const CLEAR_CONFIRM_MESSAGE = 'Удалить все задачи?';

/** Текст тоста отмены после удаления всех задач. */
export const CLEAR_UNDO_LABEL = 'Все задачи удалены';

/** Тексты очистки всего списка: подтверждение и отмена. */
interface TodoClearTexts {
  readonly confirmMessage: string;
  readonly undoLabel: string;
}

/** Текст тоста отмены после удаления одной задачи. */
export function deletedTodoLabel(title: string): string {
  return `Удалена задача: ${title}`;
}

/** Запас, чтобы сброс отметок пришёлся уже после полуночи, а не на границу суток. */
export const MIDNIGHT_GRACE_MS = 100;

/** Запас, чтобы обновление подписи возраста пришёлось уже после границы, а не на неё. */
export const AGE_GRACE_MS = 100;

/** Зависимости для создания приложения списка задач. */
export interface TodoAppDependencies {
  readonly input: HTMLInputElement;
  readonly addButton: HTMLButtonElement;
  /**
   * Кнопка «Очистить всё»: удаляет все задачи после подтверждения.
   * Не у всякого списка она есть — ежедневные задачи разом не стирают.
   */
  readonly clearButton?: HTMLButtonElement;
  /** Список задач; клики по строкам задач — по галочке, тексту или полям строки — обрабатываются делегированием. */
  readonly list: HTMLElement;
  readonly storage: TodoStorage;
  readonly clock: Clock;
  /** Диалог подтверждения удаления всех задач — нужен только списку с кнопкой «Очистить всё». */
  readonly confirmDialog?: ConfirmDialog;
  readonly view: TodoView;
  /** Отмена последнего разрушающего действия; без неё удаление не отменяется. */
  readonly undo?: Undo;
  /**
   * Ждёт ближайшей смены подписи возраста («2 часа назад»): пока страница открыта, подписи задач
   * стареют без перерисовки списка. Без тикера они обновляются только при перерисовке.
   */
  readonly ticker?: Ticker;
  /**
   * Счётчик невыполненных задач на кнопке вкладки (`ui/tabBadge.ts`): обновляется при каждой
   * перерисовке списка. Без него счётчика на вкладке нет.
   */
  readonly badge?: TabBadge;
  /**
   * Хлопушка (`ui/confetti.ts`): салют конфетти из нажатой кнопки-отметки, когда задача
   * отмечена выполненной. Без неё отметка проходит без салюта.
   */
  readonly confetti?: Confetti;
}

/** Зависимости для создания приложения ежедневных задач. */
export interface DailyTodoAppDependencies extends TodoAppDependencies {
  /** Ждёт ближайшей полуночи (в новый день отметки сбрасываются) и смены подписей возраста, пока страница открыта. */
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
  /** Очистка всего списка; отсутствие — кнопки «Очистить всё» у этого списка нет. */
  readonly clear?: TodoClearTexts;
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
  clear: { confirmMessage: CLEAR_CONFIRM_MESSAGE, undoLabel: CLEAR_UNDO_LABEL },
};

/**
 * Ежедневные задачи: отметка выполнения сбрасывается в новый день; сами задачи не удаляются —
 * поэтому список нельзя стереть разом: кнопки «Очистить всё» у него нет.
 */
const DAILY_TODO_RULES: TodoRules = {
  restore: resetDailyTodos,
  advance: resetDailyTodos,
};

/** Слежение за страницей: ежедневные задачи проверяют смену суток, когда страница снова становится видимой. */
interface TimeTracking {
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
 *
 * Кнопки «Очистить всё» у списка нет: ежедневные задачи — не разовые дела, стереть весь
 * список разом нельзя, отдельную задачу удаляют кнопкой в её строке.
 */
export function createDailyTodoApp(deps: DailyTodoAppDependencies): DailyTodoApp {
  return createTaskListApp(deps, DAILY_TODO_RULES, { page: deps.page });
}

function createTaskListApp(deps: TodoAppDependencies, rules: TodoRules, tracking: TimeTracking | null): DailyTodoApp {
  let started = false;
  /** Номер запуска: восстановление после отмены не возвращает прежний список, если с тех пор приложение перезапускалось (например, загрузили конфигурацию). */
  let epoch = 0;
  let items: readonly TodoItem[] = [];
  let addButtonListener: (() => void) | null = null;
  let inputListener: ((event: KeyboardEvent) => void) | null = null;
  let listListener: ((event: Event) => void) | null = null;
  let clearButtonListener: (() => void) | null = null;
  let dblClickListener: ((event: MouseEvent) => void) | null = null;
  let visibilityListener: (() => void) | null = null;

  function persist(): void {
    const saved = deps.storage.save(serializeTodos(items));
    deps.view.setStorageWarning(!saved);
  }

  /** Перерисовывает список с текущим временем (подписи возраста), обновляет счётчик на вкладке и ждёт ближайшей смены подписей. */
  function draw(): void {
    deps.view.render(items, deps.clock.now());
    deps.badge?.set(openTodoCount(items));
    followTime();
  }

  function add(): boolean {
    const title = deps.input.value;
    if (title.trim() === '') {
      return false;
    }
    items = addTodo(items, title, deps.clock.now());
    deps.input.value = '';
    persist();
    draw();
    return true;
  }

  /**
   * Возвращает список, каким он был до разрушающего действия, — тот же путь, что и действие
   * пользователя: запись в наблюдаемое хранилище и отрисовка. Ничего не делает, если с тех пор
   * приложение перезапускалось или остановлено: его состояние уже другое.
   */
  function restoreSnapshot(snapshot: readonly TodoItem[], snapshotEpoch: number): void {
    if (!started || snapshotEpoch !== epoch) {
      return;
    }
    items = snapshot;
    persist();
    draw();
  }

  /** Запоминает разрушенное состояние для отмены, если отмена подключена. */
  function offerUndo(label: string, restore: () => void): void {
    deps.undo?.push({ label, restore });
  }

  /** Удаляет все задачи — выполненные и невыполненные — после подтверждения. Пустой список не очищается. */
  function clearAll(texts: TodoClearTexts, confirmDialog: ConfirmDialog): void {
    if (items.length === 0 || !confirmDialog.confirm(texts.confirmMessage)) {
      return;
    }
    const previous = items;
    const snapshotEpoch = epoch;
    items = [];
    persist();
    draw();
    offerUndo(texts.undoLabel, () => restoreSnapshot(previous, snapshotEpoch));
  }

  /** Правка названия: пустое название ничего не меняет. Правка — не разрушительное действие, в отмену не попадает. */
  function rename(target: TodoItem, title: string): void {
    const next = renameTodo(items, target, title);
    if (next === items) {
      return;
    }
    items = next;
    persist();
    draw();
  }

  /** Перестановка задачи: порядок задаёт перетаскивание или ↑ ↓; не разрушительное действие, в отмену не попадает. */
  function reorder(target: TodoItem, before: TodoItem | null): void {
    const next = moveTodo(items, target, before);
    if (next === items) {
      return;
    }
    items = next;
    persist();
    draw();
  }

  /**
   * Удаляет одну задачу — с отменой из тоста. Фокус был в списке (например, на кнопке
   * «Удалить»): он переходит на кнопку отметки соседней строки — следующей, а если
   * удалена последняя, — предыдущей, — а когда задач не осталось, в поле ввода.
   */
  function remove(target: TodoItem): void {
    const doc = deps.list.ownerDocument;
    const active = doc.activeElement;
    const hadFocus = active !== null && deps.list.contains(active);
    const index = items.indexOf(target);
    if (index === -1) {
      return;
    }
    const previous = items;
    const snapshotEpoch = epoch;
    items = removeTodo(items, target);
    persist();
    draw();
    offerUndo(deletedTodoLabel(target.title), () => restoreSnapshot(previous, snapshotEpoch));
    if (hadFocus) {
      const neighbor = items[Math.min(index, items.length - 1)];
      if (neighbor === undefined) {
        deps.input.focus();
      }
      else {
        deps.view.focusCheck(neighbor);
      }
    }
  }

  /**
   * Переключает отметку задачи. Выполненная задача — праздник: из нажатой кнопки-отметки
   * вылетает салют конфетти, а кнопка-отметка строки на новом месте (в конце списка)
   * подпрыгивает. Снятая отметка ничего не празднует. anchor — кнопка-отметка нажатой строки.
   */
  function toggle(target: TodoItem, anchor: HTMLElement | null): void {
    const active = deps.list.ownerDocument.activeElement;
    const hadFocus = active !== null && deps.list.contains(active);
    const result = toggleTodo(items, target, deps.clock.now());
    if (result === null) {
      return;
    }
    items = result.items;
    persist();
    // Салют — до перерисовки: строка выполненной задачи строится заново на другом месте,
    // а бумажки вылетают из той кнопки, которую нажали, — пока она ещё в документе.
    const done = result.item.check;
    if (done && anchor !== null) {
      deps.confetti?.burst(anchor);
    }
    draw();
    if (done) {
      deps.view.popCheck(result.item);
    }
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
    draw();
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

  /**
   * Ждёт ближайшего изменения списка, пока страница открыта: для ежедневных задач — полуночи
   * (в новый день отметки сбрасываются), для всякой невыполненной задачи с корректной датой создания —
   * момента, когда её подпись возраста («2 часа назад») должна измениться (у выполненных подписи нет).
   * Берётся более ранний из них.
   * Новое расписание заменяет прежнее; ждать нечего — прежнее отменяется.
   */
  function followTime(): void {
    const ticker = deps.ticker;
    if (ticker === undefined) {
      return;
    }
    const now = deps.clock.now();
    let delay = tracking === null ? Number.POSITIVE_INFINITY : msUntilNextDay(now, MIDNIGHT_GRACE_MS);
    for (const item of items) {
      const untilChange = msUntilCreatedAgoChanges(item, now);
      if (untilChange !== null) {
        delay = Math.min(delay, untilChange + AGE_GRACE_MS);
      }
    }
    if (!Number.isFinite(delay)) {
      ticker.cancel();
      return;
    }
    ticker.schedule(() => {
      app.refresh();
    }, delay);
  }

  const app: DailyTodoApp = {
    start() {
      if (started) {
        return;
      }
      started = true;
      epoch += 1;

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

      // Сначала — кнопки действий строки: их клик действует даже после двойного щелчка
      // или выделения текста. Идёт правка названия — отметка кликом не переключается.
      listListener = (event) => {
        const action = deps.view.actionFor(event.target);
        if (action === 'drag') {
          return;
        }
        if (action !== null) {
          const target = deps.view.itemFor(event.target);
          if (target !== null && action === 'delete') {
            remove(target);
          }
          else if (target !== null) {
            deps.view.beginEdit(target);
          }
          return;
        }
        if (deps.view.isEditing() || !isToggleClick(event, deps.list)) {
          return;
        }
        const target = deps.view.itemFor(event.target);
        if (target !== null) {
          toggle(target, deps.view.checkButtonFor(event.target));
        }
      };
      deps.list.addEventListener('click', listListener);

      // Двойной щелчок по названию открывает правку (отметку двойной щелчок и так не переключает).
      dblClickListener = (event) => {
        if (deps.view.isEditing() || !deps.view.isTitle(event.target)) {
          return;
        }
        const target = deps.view.itemFor(event.target);
        if (target !== null) {
          deps.view.beginEdit(target);
        }
      };
      deps.list.addEventListener('dblclick', dblClickListener);

      // Enter и потеря фокуса поля правки: сохранённое название меняет задачу.
      deps.view.onEdit((target, title) => {
        rename(target, title);
      });

      // Перестановка задачи за рукоятку или ↑ ↓: порядок не разрушительный, в отмену не попадает.
      deps.view.onReorder((target, before) => {
        reorder(target, before);
      });

      // «Очистить всё» есть только у обычных задач: ежедневные разом не стирают —
      // их список переживает дни, сбрасываются лишь отметки.
      const clearButton = deps.clearButton;
      const confirmDialog = deps.confirmDialog;
      if (clearButton !== undefined && rules.clear !== undefined && confirmDialog !== undefined) {
        const texts = rules.clear;
        clearButtonListener = () => {
          clearAll(texts, confirmDialog);
        };
        clearButton.addEventListener('click', clearButtonListener);
      }

      if (tracking !== null) {
        // Страница могла спать в момент смены суток: вернувшись на неё, список проверяется сразу.
        const page = tracking.page ?? document;
        visibilityListener = () => {
          if (!page.hidden) {
            app.refresh();
          }
        };
        page.addEventListener('visibilitychange', visibilityListener);
      }

      draw();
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

      if (dblClickListener !== null) {
        deps.list.removeEventListener('dblclick', dblClickListener);
        dblClickListener = null;
      }

      if (clearButtonListener !== null && deps.clearButton !== undefined) {
        deps.clearButton.removeEventListener('click', clearButtonListener);
        clearButtonListener = null;
      }

      if (visibilityListener !== null && tracking !== null) {
        (tracking.page ?? document).removeEventListener('visibilitychange', visibilityListener);
        visibilityListener = null;
      }

      deps.ticker?.cancel();
    },
    refresh() {
      if (!started) {
        return;
      }
      advance();
      deps.view.updateAges(deps.clock.now());
      followTime();
    },
    items() {
      return items;
    },
  };

  return app;
}
