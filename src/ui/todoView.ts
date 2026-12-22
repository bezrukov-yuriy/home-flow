import type { TodoItem } from '../domain/todo';

/** Элементы DOM для представления списка задач. */
export interface TodoViewElements {
  list: HTMLElement;
  storageWarning: HTMLElement;
  /** Кнопка «Очистить всё»: доступна, только когда в списке есть задачи. */
  clearButton: HTMLButtonElement;
}

/** Представление списка задач. */
export interface TodoView {
  /**
   * Полностью обновляет список: порядок элементов равен порядку задач в массиве.
   * Кнопка «Очистить всё» доступна, только когда список не пуст.
   */
  render(items: readonly TodoItem[]): void;
  /** Задача, которой принадлежит нажатый элемент — кнопка отметки, текст или поля строки, — или null, если клик мимо строк задач. */
  itemFor(target: EventTarget | null): TodoItem | null;
  /** Переводит фокус на кнопку отметки задачи — например, после её перестановки в списке. */
  focusCheck(item: TodoItem): void;
  /** Показывает или прячет предупреждение, что задачи не сохраняются. */
  setStorageWarning(visible: boolean): void;
}

/** Элементы одной строки списка. */
interface ItemNodes {
  readonly li: HTMLLIElement;
  readonly button: HTMLButtonElement;
  readonly title: HTMLElement;
}

/** Значок кнопки отметки. */
const CHECK_MARK = '✓';

/** Создаёт представление списка задач из элементов DOM. */
export function createTodoView(elements: TodoViewElements): TodoView {
  const { list, storageWarning, clearButton } = elements;
  const doc = list.ownerDocument;
  const seen = new Map<TodoItem, ItemNodes>();
  let rendered: readonly TodoItem[] = [];
  let ordered: HTMLLIElement[] = [];

  function build(): ItemNodes {
    const li = doc.createElement('li');
    li.className = 'todo';

    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'todo-check';
    button.textContent = CHECK_MARK;
    button.setAttribute('aria-label', 'Выполнена');

    const title = doc.createElement('span');
    title.className = 'todo-title';

    li.append(button, title);
    return { li, button, title };
  }

  function apply(nodes: ItemNodes, item: TodoItem): void {
    nodes.li.classList.toggle('done', item.check);
    nodes.button.setAttribute('aria-pressed', item.check ? 'true' : 'false');
    nodes.title.textContent = item.title;
  }

  function render(items: readonly TodoItem[]): void {
    const keep = new Set(items);
    const next: HTMLLIElement[] = [];

    for (const item of items) {
      let nodes = seen.get(item);
      if (nodes === undefined) {
        nodes = build();
        seen.set(item, nodes);
      }
      apply(nodes, item);
      next.push(nodes.li);
    }

    for (const [item, nodes] of seen) {
      if (!keep.has(item)) {
        nodes.li.remove();
        seen.delete(item);
      }
    }

    list.append(...next);
    rendered = items;
    ordered = next;

    clearButton.disabled = items.length === 0;
  }

  return {
    render,
    itemFor(target) {
      if (!(target instanceof Element)) {
        return null;
      }
      const row = target.closest('.todo');
      if (row === null || !list.contains(row)) {
        return null;
      }
      const index = ordered.findIndex((li) => li === row);
      return rendered[index] ?? null;
    },
    focusCheck(item) {
      seen.get(item)?.button.focus();
    },
    setStorageWarning(visible) {
      storageWarning.hidden = !visible;
    },
  };
}
