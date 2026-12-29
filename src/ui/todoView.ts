/**
 * Список задач: по строке на задачу; элементы строк переиспользуются между отрисовками
 * (новые добавляются, пропавшие удаляются), поэтому объект задачи — ключ карты узлов.
 *
 * Строка: рукоятка перетаскивания (`.todo-drag`, видна только у невыполненных), кнопка-отметка,
 * блок текста (`.todo-body`) с названием и подписью возраста под ним (`.todo-created` — «Создана
 * 2 часа назад»; её обновляет updateAges, не перестраивая строки) и кнопки действий — «Изменить»
 * (правка названия) и «Удалить» (кнопки `.todo-edit-button` и `.todo-delete-button`). Клики по списку
 * приложение разбирает делегированием: сначала actionFor (нажата кнопка действия?), затем — отметка.
 * Правка — поле вместо названия: Enter сохраняет, Esc отменяет, потеря фокуса сохраняет.
 */
import type { TodoItem } from '../domain/todo';
import { createdAgoText } from '../domain/todo';
import { createIcon } from './icons';
import { createSortableList } from './sortableList';

/** Элементы DOM для представления списка задач. */
export interface TodoViewElements {
  list: HTMLElement;
  storageWarning: HTMLElement;
  /**
   * Кнопка «Очистить всё»: доступна, только когда в списке есть задачи.
   * Не у всякого списка она есть — у ежедневных задач список нельзя стереть разом.
   */
  clearButton?: HTMLButtonElement;
  /**
   * Сообщение пустого списка («Задач нет») — сосед списка, не его ребёнок:
   * показывается, когда задач нет. Без него список просто пуст.
   */
  emptyState?: HTMLElement;
}

/** Действие кнопки строки: перетащить, изменить название или удалить задачу. */
export type TodoAction = 'drag' | 'edit' | 'delete';

/** Представление списка задач. */
export interface TodoView {
  /**
   * Полностью обновляет список: порядок элементов равен порядку задач в массиве; now — текущее
   * время, по нему считаются подписи возраста «Создана …». Кнопка «Очистить всё», если она есть,
   * доступна, только когда список не пуст; когда задач нет, показывается сообщение пустого списка
   * (если оно передано). Правка не прерывается.
   */
  render(items: readonly TodoItem[], now: Date): void;
  /**
   * Обновляет только подписи возраста по текущему времени: строки не перестраиваются,
   * поэтому правка названия и перетаскивание не прерываются. Подпись меняется, только если текст изменился.
   */
  updateAges(now: Date): void;
  /** Задача, которой принадлежит нажатый элемент — кнопка отметки, текст или поля строки, — или null, если клик мимо строк задач. */
  itemFor(target: EventTarget | null): TodoItem | null;
  /** Какая кнопка действия строки — «Изменить» или «Удалить» — под целью события; null, если это не кнопка действия. */
  actionFor(target: EventTarget | null): TodoAction | null;
  /** Цель события — название задачи (по двойному щелчку открывается правка). */
  isTitle(target: EventTarget | null): boolean;
  /** Идёт ли правка названия: клики по списку отметку тогда не переключают. */
  isEditing(): boolean;
  /** Открывает правку названия задачи: вместо названия — поле с текущим текстом, фокус в нём. */
  beginEdit(item: TodoItem): void;
  /** Закрывает правку, не сохраняя изменений. */
  endEdit(): void;
  /**
   * Подписывает на сохранение названия: Enter и потеря фокуса полем правки сообщают
   * новый текст, если он не пуст и изменился.
   */
  onEdit(listener: (item: TodoItem, title: string) => void): void;
  /**
   * Подписывает на перестановку: перетаскивание за рукоятку или ↑ ↓ на ней;
   * задача встаёт перед `before`, `null` — в конец невыполненных.
   */
  onReorder(listener: (item: TodoItem, before: TodoItem | null) => void): void;
  /** Переводит фокус на кнопку отметки задачи — например, после её перестановки в списке. */
  focusCheck(item: TodoItem): void;
  /** Показывает или прячет предупреждение, что задачи не сохраняются. */
  setStorageWarning(visible: boolean): void;
}

/** Элементы одной строки списка. */
interface ItemNodes {
  readonly li: HTMLLIElement;
  readonly button: HTMLButtonElement;
  /** Блок текста: название и подпись возраста; поле правки заменяет в нём название. */
  readonly body: HTMLSpanElement;
  readonly title: HTMLSpanElement;
  /** Подпись возраста («Создана 2 часа назад»): иконка часов и текст; скрыта, если даты создания нет. */
  readonly created: HTMLSpanElement;
  readonly createdText: Text;
  readonly dragButton: HTMLButtonElement | null;
  readonly editButton: HTMLButtonElement;
  readonly deleteButton: HTMLButtonElement;
  /** Поле правки: есть, только пока задача редактируется. */
  editInput: HTMLInputElement | null;
}

/** Создаёт кнопку действия строки — иконку с именем для программ чтения с экраном. */
function buildAction(
  doc: Document,
  className: string,
  icon: 'pencil' | 'trash' | 'grip-vertical',
  label: string,
): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = `todo-action ${className}`;
  button.setAttribute('aria-label', label);
  button.title = label;
  button.replaceChildren(createIcon(doc, icon));
  return button;
}

/** Создаёт представление списка задач из элементов DOM. */
export function createTodoView(elements: TodoViewElements): TodoView {
  const { list, storageWarning, clearButton, emptyState } = elements;
  const doc = list.ownerDocument;
  const seen = new Map<TodoItem, ItemNodes>();
  let rendered: readonly TodoItem[] = [];
  let ordered: HTMLLIElement[] = [];
  /** Задача, название которой правится; null — правки нет. */
  let editing: TodoItem | null = null;
  let editListener: ((item: TodoItem, title: string) => void) | null = null;
  let reorderListener: ((item: TodoItem, before: TodoItem | null) => void) | null = null;

  function build(item: TodoItem): ItemNodes {
    const li = doc.createElement('li');
    li.className = 'todo';

    // Кнопка-отметка — круг с галочкой (SVG-иконка); имя кнопки читают программы чтения с экрана.
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'todo-check';
    button.replaceChildren(createIcon(doc, 'check'));
    button.setAttribute('aria-label', 'Выполнена');

    const title = doc.createElement('span');
    title.className = 'todo-title';

    // Подпись возраста под названием: иконка часов и текст, который задаёт updateAges.
    const created = doc.createElement('span');
    created.className = 'todo-created';
    const createdText = doc.createTextNode('');
    created.append(createIcon(doc, 'clock'), createdText);

    const body = doc.createElement('span');
    body.className = 'todo-body';
    body.append(title, created);

    // Рукоятка перетаскивания — только у невыполненной задачи: выполненные не переставляются.
    // Это кнопка действий (те же размер и видимость), первой в блоке действий.
    const dragButton = item.check
      ? null
      : buildAction(doc, 'todo-drag', 'grip-vertical', 'Переместить задачу');
    if (dragButton !== null) {
      dragButton.title = 'Перетащите, чтобы изменить порядок (или ↑ ↓)';
    }

    const editButton = buildAction(doc, 'todo-edit-button', 'pencil', 'Изменить');
    const deleteButton = buildAction(doc, 'todo-delete-button', 'trash', 'Удалить');
    const actions = doc.createElement('span');
    actions.className = 'todo-actions';
    actions.append(...(dragButton === null ? [] : [dragButton]), editButton, deleteButton);

    li.append(button, body, actions);
    return { li, button, body, title, created, createdText, dragButton, editButton, deleteButton, editInput: null };
  }

  function apply(nodes: ItemNodes, item: TodoItem): void {
    nodes.li.classList.toggle('done', item.check);
    nodes.button.setAttribute('aria-pressed', item.check ? 'true' : 'false');
    // Правка не прерывается перерисовкой: в поле — ещё не сохранённый текст.
    if (editing !== item) {
      nodes.title.textContent = item.title;
    }
  }

  /** Обновляет подписи возраста всех строк; без корректной даты создания подпись скрыта. */
  function updateAges(now: Date): void {
    for (const [item, nodes] of seen) {
      const text = createdAgoText(item, now);
      nodes.created.hidden = text === null;
      if (text !== null && nodes.createdText.data !== text) {
        nodes.createdText.data = text;
      }
    }
  }

  function render(items: readonly TodoItem[], now: Date): void {
    const keep = new Set(items);
    const next: HTMLLIElement[] = [];

    for (const item of items) {
      let nodes = seen.get(item);
      if (nodes === undefined) {
        nodes = build(item);
        seen.set(item, nodes);
      }
      apply(nodes, item);
      next.push(nodes.li);
    }

    for (const [item, nodes] of seen) {
      if (!keep.has(item)) {
        if (editing === item) {
          endEdit();
        }
        nodes.li.remove();
        seen.delete(item);
      }
    }

    updateAges(now);
    list.append(...next);
    rendered = items;
    ordered = next;

    if (clearButton !== undefined) {
      clearButton.disabled = items.length === 0;
    }
    if (emptyState !== undefined) {
      emptyState.hidden = items.length > 0;
    }
  }

  /** Закрывает правку: поле заменяется названием; фокус остаётся там, где был. */
  function endEdit(): void {
    if (editing === null) {
      return;
    }
    const item = editing;
    const nodes = seen.get(item);
    editing = null;
    if (nodes === undefined || nodes.editInput === null) {
      return;
    }
    nodes.editInput.replaceWith(nodes.title);
    nodes.editInput = null;
    nodes.title.textContent = item.title;
  }

  /**
   * Завершает правку: сообщает новый текст, если он не пуст и изменился.
   * После Enter фокус — на кнопке отметки той же строки: строка узнаётся по месту,
   * потому что после сохранения задача — уже другой объект, и строка строится заново.
   */
  function commitEdit(item: TodoItem, focusCheck: boolean): void {
    const nodes = seen.get(item);
    const position = nodes === undefined ? -1 : ordered.indexOf(nodes.li);
    const title = nodes?.editInput?.value.trim() ?? '';
    endEdit();
    if (title !== '' && title !== item.title && editListener !== null) {
      editListener(item, title);
    }
    // При потере фокуса он уже ушёл в другое место — возвращать его не нужно.
    if (focusCheck && position >= 0) {
      const current = rendered[position];
      if (current !== undefined) {
        seen.get(current)?.button.focus();
      }
    }
  }

  // Перетаскивание за рукоятку и клавиши ↑ ↓ на ней: строка опознаётся по месту в последней отрисовке.
  createSortableList<TodoItem>(list, {
    rowSelector: '.todo',
    handleSelector: '.todo-drag',
    itemFor: (row) => {
      const index = ordered.findIndex((li) => li === row);
      return rendered[index] ?? null;
    },
    onDrop: (item, before) => {
      reorderListener?.(item, before);
    },
  });

  return {
    render,

    updateAges,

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

    actionFor(target) {
      if (!(target instanceof Element)) {
        return null;
      }
      const dragButton = target.closest('.todo-drag');
      if (dragButton !== null && list.contains(dragButton)) {
        return 'drag';
      }
      const button = target.closest('.todo-action');
      if (button === null || !list.contains(button)) {
        return null;
      }
      return button.classList.contains('todo-edit-button') ? 'edit' : 'delete';
    },

    isTitle(target) {
      return target instanceof Element && target.closest('.todo-title') !== null && list.contains(target);
    },

    isEditing() {
      return editing !== null;
    },

    beginEdit(item) {
      const nodes = seen.get(item);
      if (nodes === undefined) {
        return;
      }
      if (editing !== null) {
        commitEdit(editing, false);
      }
      editing = item;
      const input = doc.createElement('input');
      input.type = 'text';
      input.className = 'todo-edit';
      input.value = item.title;
      input.setAttribute('aria-label', 'Название задачи');
      nodes.title.replaceWith(input);
      nodes.editInput = input;

      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.isComposing) {
          event.preventDefault();
          commitEdit(item, true);
        }
        else if (event.key === 'Escape') {
          event.preventDefault();
          endEdit();
          seen.get(item)?.button.focus();
        }
      });
      // Клик вне поля: правка сохраняется — но фокус остаётся там, куда его увёл клик.
      input.addEventListener('blur', () => {
        if (editing === item) {
          commitEdit(item, false);
        }
      });

      input.focus();
      input.select();
    },

    endEdit,

    onEdit(listener) {
      editListener = listener;
    },

    onReorder(listener) {
      reorderListener = listener;
    },

    focusCheck(item) {
      seen.get(item)?.button.focus();
    },

    setStorageWarning(visible) {
      storageWarning.hidden = !visible;
    },
  };
}
