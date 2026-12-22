import type { TodoItem } from '../domain/todo';
import { addTodo, parseTodos, pruneTodos, serializeTodos, sortTodos, toggleTodo } from '../domain/todo';
import type { Clock } from '../services/clock';
import type { ConfirmDialog } from '../services/confirm';
import type { TodoStorage } from '../services/storage';
import type { TodoView } from '../ui/todoView';
import { isToggleClick } from './toggleClick';

/** Вопрос, которым приложение переспрашивает перед удалением всех задач. */
export const CLEAR_CONFIRM_MESSAGE = 'Удалить все задачи? Отменить это действие будет нельзя.';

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

/** Приложение списка задач. */
export interface TodoApp {
  start(): void;
  stop(): void;
  /** Текущий список в порядке показа. */
  items(): readonly TodoItem[];
}

/** Создаёт приложение списка задач. */
export function createTodoApp(deps: TodoAppDependencies): TodoApp {
  let started = false;
  let items: readonly TodoItem[] = [];
  let addButtonListener: (() => void) | null = null;
  let inputListener: ((event: KeyboardEvent) => void) | null = null;
  let listListener: ((event: Event) => void) | null = null;
  let clearButtonListener: (() => void) | null = null;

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
    if (items.length === 0 || !deps.confirmDialog.confirm(CLEAR_CONFIRM_MESSAGE)) {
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

  /** Восстанавливает список из хранилища и удаляет задачи, выполненные более недели назад. */
  function restore(): void {
    const saved = deps.storage.load();
    const parsed = saved === null ? null : parseTodos(saved);
    if (parsed === null) {
      items = [];
      return;
    }
    items = pruneTodos(sortTodos(parsed), deps.clock.now());
    if (items.length !== parsed.length) {
      persist();
    }
  }

  const app: TodoApp = {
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
    },
    items() {
      return items;
    },
  };

  return app;
}
