/**
 * Список задач: по строке на задачу; элементы строк переиспользуются между отрисовками
 * (новые добавляются, пропавшие удаляются), поэтому объект задачи — ключ карты узлов.
 *
 * Строка: рукоятка перетаскивания (`.todo-drag`, видна только у невыполненных), кнопка-отметка,
 * блок текста (`.todo-body`) с названием и подписью возраста под ним (`.todo-created` — «2 часа
 * назад»; её обновляет updateAges, не перестраивая строки; старше суток она жёлтая,
 * старше двух — красная — `data-age`; у выполненной задачи подписи нет — скрыта) и кнопки действий — «Изменить»
 * (правка названия) и «Удалить» (кнопки `.todo-edit-button` и `.todo-delete-button`). Клики по списку
 * приложение разбирает делегированием: сначала actionFor (нажата кнопка действия?), затем — отметка.
 * Правка — поле вместо названия: Enter сохраняет, Esc отменяет, потеря фокуса сохраняет.
 *
 * Перерисовка переставляет строки плавно (FLIP — First, Last, Invert, Play): до изменений в DOM
 * запоминается, где строки стоят, после — каждая строка, оказавшаяся на другом месте, начинается
 * смещением на разницу и привозится на место анимацией (`Motion` — ui/motion.ts; без неё строки
 * встают сразу). Так выполненная задача уезжает в конец списка, а остальные подъезжают на её место.
 * Строка, перестроенная на новом месте (отметка задачи даёт новый объект задачи), узнаётся по
 * названию исчезнувшей строки. Перетаскивание вызывает перерисовку, пока его сдвиги на местах, —
 * поэтому поставленная пользователем строка не едет второй раз.
 */
import type { TodoItem } from '../domain/todo';
import { createdAgeLevel, createdAgoText } from '../domain/todo';
import { createIcon } from './icons';
import type { Motion } from './motion';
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

/** Настройки представления списка задач. */
export interface TodoViewOptions {
  /**
   * Анимации строк (ui/motion.ts): строка, оказавшаяся после перерисовки на другом месте, плавно
   * переезжает туда. Без неё строки встают на места сразу.
   */
  readonly motion?: Motion;
}

/** Представление списка задач. */
export interface TodoView {
  /**
   * Полностью обновляет список: порядок элементов равен порядку задач в массиве; now — текущее
   * время, по нему считаются подписи возраста («2 часа назад») и их подсветка (только у невыполненных
   * задач). Кнопка «Очистить всё», если она есть,
   * доступна, только когда список не пуст; когда задач нет, показывается сообщение пустого списка
   * (если оно передано). Правка не прерывается. Строки, оказавшиеся на других местах, плавно
   * переезжают туда — когда передана анимация `motion`.
   */
  render(items: readonly TodoItem[], now: Date): void;
  /**
   * Обновляет только подписи возраста по текущему времени — текст и подсветку: строки не перестраиваются,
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
  /** Кнопка-отметка строки, которой принадлежит цель события, — или null, если цель мимо строк задач. */
  checkButtonFor(target: EventTarget | null): HTMLButtonElement | null;
  /** Кнопка-отметка задачи подпрыгивает — сразу после того, как задача отмечена выполненной (класс `todo-check-pop`). */
  popCheck(item: TodoItem): void;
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
  /**
   * Подпись возраста («2 часа назад»): иконка часов и текст; скрыта, если даты создания нет
   * и у выполненной задачи; `data-age` — подсветка возраста.
   */
  readonly created: HTMLSpanElement;
  readonly createdText: Text;
  readonly dragButton: HTMLButtonElement | null;
  readonly editButton: HTMLButtonElement;
  readonly deleteButton: HTMLButtonElement;
  /** Поле правки: есть, только пока задача редактируется. */
  editInput: HTMLInputElement | null;
}

/**
 * Положение строк до перерисовки — откуда они плавно переедут на новые места (FLIP).
 */
interface RowTops {
  /** Верх остающейся строки — по её элементу. */
  readonly staying: Map<HTMLLIElement, number>;
  /**
   * Верха исчезающих строк по названию задачи, в порядке списка: появившаяся вместо такой строки
   * строка с тем же названием — та же задача, перестроенная на новом месте (отметка меняет объект задачи).
   */
  readonly leaving: Map<string, number[]>;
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
export function createTodoView(elements: TodoViewElements, options: TodoViewOptions = {}): TodoView {
  const { list, storageWarning, clearButton, emptyState } = elements;
  const { motion } = options;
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
    // Подпрыгивание отметки (popCheck) — однократная анимация: класс снимается, когда она кончилась.
    button.addEventListener('animationend', (event) => {
      if (event.target === button) {
        button.classList.remove('todo-check-pop');
      }
    });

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

  /**
   * Обновляет подписи возраста всех строк; без корректной даты создания и у выполненной задачи
   * подпись скрыта. Подпись старше суток — жёлтая (`data-age="warn"`), старше двух — красная
   * (`data-age="alert"`).
   */
  function updateAges(now: Date): void {
    for (const [item, nodes] of seen) {
      const text = createdAgoText(item, now);
      nodes.created.hidden = text === null;
      if (text !== null && nodes.createdText.data !== text) {
        nodes.createdText.data = text;
      }
      const level = createdAgeLevel(item, now);
      if (level === 'normal') {
        nodes.created.removeAttribute('data-age');
      }
      else {
        nodes.created.setAttribute('data-age', level);
      }
    }
  }

  /**
   * First (FLIP): где строки видны до любых изменений в DOM — вместе со сдвигами перетаскивания
   * и идущей анимацией; исчезающие запоминаются по названию.
   */
  function measureTops(keep: ReadonlySet<TodoItem>): RowTops {
    const staying = new Map<HTMLLIElement, number>();
    const leaving = new Map<string, number[]>();
    for (const [item, nodes] of seen) {
      const top = nodes.li.getBoundingClientRect().top;
      if (keep.has(item)) {
        staying.set(nodes.li, top);
      }
      else {
        leaving.set(item.title, [...(leaving.get(item.title) ?? []), top]);
      }
    }
    return { staying, leaving };
  }

  /**
   * Расставляет строки в порядке next, переставляя только те, что стоят не на своём месте:
   * остальные остаются в документе нетронутыми — фокус, выделение и анимации внутри них не прерываются.
   */
  function arrange(next: readonly HTMLLIElement[]): void {
    let cursor = list.firstElementChild;
    for (const li of next) {
      if (li === cursor) {
        cursor = cursor.nextElementSibling;
      }
      else {
        list.insertBefore(li, cursor);
      }
    }
  }

  /**
   * Положение строки по раскладке — куда она встала после перерисовки, без трансформаций:
   * не учитывает ни сдвиги перетаскивания (они очищаются после перерисовки), ни идущую анимацию
   * (её заменяет новая). В координатах окна, как у getBoundingClientRect.
   */
  function layoutTop(li: HTMLLIElement, listTop: number): number {
    return li.offsetParent === list.offsetParent ? listTop + li.offsetTop - list.offsetTop : li.getBoundingClientRect().top;
  }

  /**
   * Invert и Play (FLIP): каждая строка, оказавшаяся после перерисовки на другом месте, начинается
   * там, где она была видна (First), и привозится на место по раскладке (Last). Новая строка, сменившая
   * исчезнувшую с тем же названием, едет с её прежнего места.
   */
  function glide(tops: RowTops, items: readonly TodoItem[]): void {
    if (motion === undefined) {
      return;
    }
    const listTop = list.getBoundingClientRect().top;
    for (let index = 0; index < items.length; index++) {
      const li = ordered[index];
      const item = items[index];
      if (li === undefined || item === undefined) {
        continue;
      }
      const was = tops.staying.get(li) ?? tops.leaving.get(item.title)?.shift();
      if (was === undefined) {
        continue;
      }
      const offset = was - layoutTop(li, listTop);
      if (Math.abs(offset) >= 1) {
        motion.slideFrom(li, offset);
      }
    }
  }

  function render(items: readonly TodoItem[], now: Date): void {
    const keep = new Set(items);
    const next: HTMLLIElement[] = [];
    // First (FLIP): где строки видны — до любых изменений в DOM.
    const tops = motion === undefined || seen.size === 0 ? null : measureTops(keep);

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
    // Перестановка уводит фокус с перемещённой строки (например, с рукоятки после ↑ ↓): вернуть его туда, где он был.
    const active = doc.activeElement;
    const focused = active instanceof HTMLElement && list.contains(active) ? active : null;
    arrange(next);
    focused?.focus({ preventScroll: true });
    rendered = items;
    ordered = next;
    // Last (FLIP): строки встали на новые места — привозим их туда из прежних.
    if (tops !== null) {
      glide(tops, items);
    }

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

  /** Задача, которой принадлежит элемент, — по строке последней отрисовки. */
  function itemFor(target: EventTarget | null): TodoItem | null {
    if (!(target instanceof Element)) {
      return null;
    }
    const row = target.closest('.todo');
    if (row === null || !list.contains(row)) {
      return null;
    }
    const index = ordered.findIndex((li) => li === row);
    return rendered[index] ?? null;
  }

  return {
    render,

    updateAges,

    itemFor,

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

    checkButtonFor(target) {
      const item = itemFor(target);
      return item === null ? null : (seen.get(item)?.button ?? null);
    },

    popCheck(item) {
      seen.get(item)?.button.classList.add('todo-check-pop');
    },

    setStorageWarning(visible) {
      storageWarning.hidden = !visible;
    },
  };
}
