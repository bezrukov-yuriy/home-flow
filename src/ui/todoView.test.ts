import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TodoView } from './todoView';
import type { TodoViewElements } from './todoView';
import { createTodoView } from './todoView';
import { toggleTodo } from '../domain/todo';
import type { TodoItem } from '../domain/todo';

const NOW = new Date(2026, 11, 15, 12, 0, 0);

function makeItem(title: string, minutesOld = 0): TodoItem {
  return {
    check: false,
    title,
    dateStart: new Date(NOW.getTime() - minutesOld * 60_000).toISOString(),
    dateEnd: '',
  };
}

/** Элементы представления с кнопкой «Очистить всё» — она есть у обычных задач. */
function makeElements(): TodoViewElements & { clearButton: HTMLButtonElement } {
  const list = document.createElement('ul');
  list.id = 'todo-list';
  const storageWarning = document.createElement('p');
  storageWarning.hidden = true;
  const clearButton = document.createElement('button');
  document.body.append(list, storageWarning);
  return { list, storageWarning, clearButton };
}

function row(list: HTMLElement, index: number): {
  li: Element;
  button: Element | null;
  title: Element | null;
} | null {
  const li = list.children[index];
  return li === undefined ? null : { li, button: li.querySelector('.todo-check'), title: li.querySelector('.todo-title') };
}

describe('createTodoView', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('renders one li.todo per task in array order: check button first, then the title', () => {
    const elements = makeElements();
    const view = createTodoView(elements);

    view.render([makeItem('Первая'), makeItem('Вторая', 1)]);

    expect(elements.list.children.length).toBe(2);
    const first = row(elements.list, 0);
    const second = row(elements.list, 1);
    expect(first?.li.tagName).toBe('LI');
    expect(first?.li.className).toBe('todo');
    expect(first?.li.classList.contains('done')).toBe(false);
    expect(first?.button?.tagName).toBe('BUTTON');
    expect(first?.button?.getAttribute('type')).toBe('button');
    expect(first?.button?.className).toBe('todo-check');
    // Значок — SVG-галочка, скрытая от программ чтения с экрана; текста у кнопки нет.
    expect(first?.button?.textContent).toBe('');
    const icon = first?.button?.firstElementChild;
    expect(icon?.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(icon?.getAttribute('class')).toBe('icon');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.children.length).toBe(1);
    expect(first?.button?.getAttribute('aria-pressed')).toBe('false');
    expect(first?.button?.getAttribute('aria-label')).toBe('Выполнена');
    expect(first?.title?.className).toBe('todo-title');
    expect(first?.title?.textContent).toBe('Первая');
    expect(second?.title?.textContent).toBe('Вторая');
    expect(first?.li.firstChild).toBe(first?.button);
  });

  it('a finished task gets class "done" and aria-pressed="true"', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    const task = makeItem('Выполненная');
    const finished = toggleTodo([task], task, NOW);
    const done = finished?.item ?? task;

    view.render([makeItem('Активная'), done]);

    const last = row(elements.list, 1);
    expect(last?.li.className).toBe('todo done');
    expect(last?.button?.getAttribute('aria-pressed')).toBe('true');
    expect(last?.title?.textContent).toBe('Выполненная');
  });

  it('reuses the same li for an untouched task and builds a new one for the toggled task', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    const first = makeItem('Первая');
    const second = makeItem('Вторая', 1);
    view.render([first, second, makeItem('Третья', 2)]);
    const firstBefore = row(elements.list, 0)?.li;
    const secondBefore = row(elements.list, 1)?.li;

    const result = toggleTodo([first, second, makeItem('Третья', 2)], first, NOW);
    view.render(result?.items ?? []);

    expect(result).not.toBeNull();
    expect(row(elements.list, 0)?.li).toBe(secondBefore);
    expect(row(elements.list, 2)?.li).not.toBe(firstBefore);
    expect(row(elements.list, 2)?.li.className).toBe('todo done');
    expect(row(elements.list, 2)?.title?.textContent).toBe('Первая');
    expect(elements.list.querySelector('.done')).toBe(row(elements.list, 2)?.li);
  });

  it('removes li of tasks that disappeared; empty list → list is empty', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    const first = makeItem('Первая');
    const second = makeItem('Вторая', 1);
    view.render([first, second]);
    expect(elements.list.children.length).toBe(2);

    view.render([second]);
    expect(elements.list.children.length).toBe(1);
    expect(row(elements.list, 0)?.title?.textContent).toBe('Вторая');

    view.render([]);
    expect(elements.list.children.length).toBe(0);
  });

  it('render enables the clear button while there are tasks and disables it for an empty list', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    expect(elements.clearButton.disabled).toBe(false);

    view.render([makeItem('Первая')]);
    expect(elements.clearButton.disabled).toBe(false);

    view.render([]);
    expect(elements.clearButton.disabled).toBe(true);

    view.render([makeItem('Вторая')]);
    expect(elements.clearButton.disabled).toBe(false);
  });

  it('renders without a clear button: the daily task list has none', () => {
    const list = document.createElement('ul');
    const storageWarning = document.createElement('p');
    document.body.append(list, storageWarning);
    const view = createTodoView({ list, storageWarning });

    view.render([makeItem('Зарядка')]);
    expect(row(list, 0)?.title?.textContent).toBe('Зарядка');

    view.render([]);
    expect(list.children.length).toBe(0);
  });

  it('a title containing <b>жирный</b> is shown as literal text', () => {
    const elements = makeElements();
    const view = createTodoView(elements);

    view.render([makeItem('<b>жирный</b>')]);

    expect(elements.list.querySelector('b')).toBeNull();
    expect(row(elements.list, 0)?.title?.textContent).toBe('<b>жирный</b>');
  });

  it('itemFor returns the task for a click on the check button, on the title and on the row itself', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    const first = makeItem('Первая');
    const second = makeItem('Вторая', 1);
    view.render([first, second]);

    expect(view.itemFor(row(elements.list, 0)?.button ?? null)).toBe(first);
    expect(view.itemFor(row(elements.list, 0)?.title ?? null)).toBe(first);
    expect(view.itemFor(row(elements.list, 0)?.li ?? null)).toBe(first);
    expect(view.itemFor(row(elements.list, 1)?.button ?? null)).toBe(second);
    expect(view.itemFor(row(elements.list, 1)?.title ?? null)).toBe(second);
  });

  it('itemFor returns null for a click outside the task rows', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    view.render([makeItem('Первая')]);

    expect(view.itemFor(elements.list)).toBeNull();
    expect(view.itemFor(document.body)).toBeNull();
    expect(view.itemFor(null)).toBeNull();
  });

  it('itemFor follows the task to its new row after re-render, for the title as well as the button', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    const first = makeItem('Первая');
    const second = makeItem('Вторая', 1);
    view.render([first, second]);

    const result = toggleTodo([first, second], first, NOW);
    view.render(result?.items ?? []);

    expect(view.itemFor(row(elements.list, 1)?.button ?? null)).toBe(result?.item);
    expect(view.itemFor(row(elements.list, 1)?.title ?? null)).toBe(result?.item);
    expect(view.itemFor(row(elements.list, 1)?.li ?? null)).toBe(result?.item);
    expect(view.itemFor(row(elements.list, 0)?.button ?? null)).toBe(second);
  });

  it('focusCheck moves focus to the check button of the task', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    const second = makeItem('Вторая', 1);
    view.render([makeItem('Первая'), second]);

    view.focusCheck(second);

    expect(document.activeElement).toBe(row(elements.list, 1)?.button);
  });

  it('setStorageWarning(true) → hidden === false; setStorageWarning(false) → hidden === true', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    view.setStorageWarning(true);
    expect(elements.storageWarning.hidden).toBe(false);
    view.setStorageWarning(false);
    expect(elements.storageWarning.hidden).toBe(true);
  });
});

describe('createTodoView: empty state', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('shows the empty-state message while there are no tasks and hides it with the first one', () => {
    const elements = makeElements();
    const emptyState = document.createElement('p');
    emptyState.className = 'empty-state';
    emptyState.hidden = true;
    elements.list.after(emptyState);
    const view = createTodoView({ ...elements, emptyState });

    view.render([]);
    expect(emptyState.hidden).toBe(false);
    // Сообщение — сосед списка: список остаётся пустым, его дети — только задачи.
    expect(elements.list.children.length).toBe(0);
    expect(elements.list.nextElementSibling).toBe(emptyState);

    view.render([makeItem('Первая')]);
    expect(emptyState.hidden).toBe(true);

    view.render([]);
    expect(emptyState.hidden).toBe(false);
  });

  it('works without the empty-state element: the list is simply empty', () => {
    const view = createTodoView(makeElements());

    expect(() => view.render([])).not.toThrow();
    expect(document.querySelector('.empty-state')).toBeNull();
  });
});

describe('createTodoView: row actions and editing', () => {
  let elements: TodoViewElements;
  let view: TodoView;
  const first = makeItem('Первая');
  const second = makeItem('Вторая', 1);

  /** Кнопки действий строки по номеру. */
  function actions(index: number): { edit: HTMLButtonElement | null; remove: HTMLButtonElement | null } {
    const row = elements.list.children[index];
    return {
      edit: row?.querySelector('.todo-edit-button') ?? null,
      remove: row?.querySelector('.todo-delete-button') ?? null,
    };
  }

  function editInput(index: number): HTMLInputElement | null {
    return elements.list.children[index]?.querySelector('.todo-edit') ?? null;
  }

  function press(input: HTMLElement, key: string): void {
    input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  }

  beforeEach(() => {
    elements = makeElements();
    view = createTodoView(elements);
    view.render([first, second]);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('each row has drag handle, check button, title and two action buttons — edit and delete', () => {
    expect(elements.list.children[0]?.children.length).toBe(3);
    const container = elements.list.children[0]?.children[2];
    expect(container?.className).toBe('todo-actions');

    const drag = container?.querySelector<HTMLButtonElement>('button.todo-drag');
    expect(drag?.tagName).toBe('BUTTON');
    expect(drag?.type).toBe('button');
    expect(drag?.className).toBe('todo-action todo-drag');
    // Рукоятка — первая кнопка блока действий: тем же размером и видимостью, что и остальные.
    expect(container?.firstElementChild).toBe(drag);
    expect(drag?.getAttribute('aria-label')).toBe('Переместить задачу');
    expect(drag?.getAttribute('title')).toBe('Перетащите, чтобы изменить порядок (или ↑ ↓)');
    expect(drag?.querySelector('svg')?.getAttribute('data-icon')).toBe('grip-vertical');

    const { edit, remove } = actions(0);
    expect(edit?.tagName).toBe('BUTTON');
    expect(edit?.type).toBe('button');
    expect(edit?.className).toBe('todo-action todo-edit-button');
    expect(edit?.getAttribute('aria-label')).toBe('Изменить');
    expect(edit?.querySelector('svg')?.getAttribute('data-icon')).toBe('pencil');
    expect(remove?.className).toBe('todo-action todo-delete-button');
    expect(remove?.getAttribute('aria-label')).toBe('Удалить');
    expect(remove?.querySelector('svg')?.getAttribute('data-icon')).toBe('trash');
    expect(edit?.textContent).toBe('');
    expect(remove?.textContent).toBe('');
    expect(actions(1).edit).not.toBe(edit);
  });

  it('actionFor names the action button under the target — including the icon inside it — and nothing else', () => {
    const { edit, remove } = actions(0);
    if (edit === null || remove === null) {
      throw new Error('action buttons not rendered');
    }

    expect(view.actionFor(edit)).toBe('edit');
    expect(view.actionFor(edit.firstElementChild)).toBe('edit');
    expect(view.actionFor(remove)).toBe('delete');
    expect(view.actionFor(row(elements.list, 0)?.button ?? null)).toBeNull();
    expect(view.actionFor(row(elements.list, 0)?.title ?? null)).toBeNull();
    expect(view.actionFor(elements.list)).toBeNull();
    expect(view.actionFor(document.body)).toBeNull();
    expect(view.actionFor(null)).toBeNull();
  });

  it('isTitle is true only for the title of a row', () => {
    expect(view.isTitle(row(elements.list, 0)?.title ?? null)).toBe(true);
    expect(view.isTitle(row(elements.list, 0)?.button ?? null)).toBe(false);
    expect(view.isTitle(actions(0).edit)).toBe(false);
    expect(view.isTitle(null)).toBe(false);
  });

  it('the drag handle belongs to unfinished tasks only; a done task has no handle', () => {
    const doneTask = toggleTodo([first], first, NOW)?.item ?? first;
    view.render([doneTask, second]);

    // Выполненная задача не переставляется: у её строки только «Изменить» и «Удалить».
    const doneRow = row(elements.list, 0)?.li;
    expect(doneRow?.querySelector('.todo-drag')).toBeNull();
    expect(doneRow?.querySelectorAll('.todo-action').length).toBe(2);
    const openRow = row(elements.list, 1)?.li;
    expect(openRow?.querySelector('button.todo-drag')).not.toBeNull();
    expect(openRow?.querySelectorAll('.todo-action').length).toBe(3);
  });

  it('actionFor on drag handle returns "drag"', () => {
    const drag = elements.list.children[0]?.querySelector('button.todo-drag');
    if (drag === null || drag === undefined) {
      throw new Error('drag button not rendered');
    }
    expect(view.actionFor(drag)).toBe('drag');
    const svg = drag.querySelector('svg');
    expect(view.actionFor(svg)).toBe('drag');
  });

  it('onReorder: ArrowDown on a handle and a pointer drag reach the listener through the controller', () => {
    const third = makeItem('Третья', 2);
    view.render([first, second, third]);
    const reorderListener = vi.fn<(item: TodoItem, before: TodoItem | null) => void>();
    view.onReorder(reorderListener);

    // Клавиша на рукоятке второй строки: встать после третьей — то есть в конец (before === null).
    const secondHandle = elements.list.children[1]?.querySelector('.todo-drag');
    secondHandle?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(reorderListener).toHaveBeenLastCalledWith(second, null);

    // Перетаскивание первой строки вниз за вторую: настоящие pointer-события, прямоугольники строк заданы.
    const rows = [...elements.list.querySelectorAll<HTMLElement>('.todo')];
    rows.forEach((li, index) => {
      vi.spyOn(li, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, index * 40, 100, 40));
    });
    rows[0]?.querySelector('.todo-drag')?.dispatchEvent(
      new PointerEvent('pointerdown', { clientY: 20, button: 0, bubbles: true, cancelable: true, pointerId: 1 }),
    );
    expect(elements.list.classList.contains('sortable-active')).toBe(true);
    elements.list.dispatchEvent(new PointerEvent('pointermove', { clientY: 70, bubbles: true, cancelable: true, pointerId: 1 }));
    elements.list.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 1 }));
    expect(reorderListener).toHaveBeenLastCalledWith(first, third);
    // После отпускания визуальные сдвиги сняты.
    expect(elements.list.classList.contains('sortable-active')).toBe(false);
    expect(rows.every((li) => li.style.transform === '')).toBe(true);
  });

  it('is not editing until beginEdit; beginEdit puts the title into a focused field', () => {
    expect(view.isEditing()).toBe(false);

    view.beginEdit(first);

    expect(view.isEditing()).toBe(true);
    const input = editInput(0);
    expect(input?.tagName).toBe('INPUT');
    expect(input?.className).toBe('todo-edit');
    expect(input?.value).toBe('Первая');
    expect(input?.getAttribute('aria-label')).toBe('Название задачи');
    expect(elements.list.children[0]?.querySelector('.todo-title')).toBeNull();
    expect(elements.list.children[0]?.children[1]).toBe(input);
    expect(document.activeElement).toBe(input);
  });

  it('Enter reports the trimmed title, ends the edit and moves focus to the check button', () => {
    const listener = vi.fn<(item: TodoItem, title: string) => void>();
    view.onEdit(listener);
    view.beginEdit(first);
    const input = editInput(0);
    if (input === null) {
      throw new Error('edit field not opened');
    }
    input.value = '  Новое название  ';

    press(input, 'Enter');

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(first, 'Новое название');
    expect(view.isEditing()).toBe(false);
    expect(editInput(0)).toBeNull();
    expect(elements.list.children[0]?.children[1]?.className).toBe('todo-title');
    expect(document.activeElement).toBe(row(elements.list, 0)?.button);
  });

  it('Escape cancels: nothing is reported, the former title returns, focus is on the check button', () => {
    const listener = vi.fn<(item: TodoItem, title: string) => void>();
    view.onEdit(listener);
    view.beginEdit(first);
    const input = editInput(0);
    if (input === null) {
      throw new Error('edit field not opened');
    }
    input.value = 'Не сохранится';

    press(input, 'Escape');

    expect(listener).not.toHaveBeenCalled();
    expect(view.isEditing()).toBe(false);
    expect(row(elements.list, 0)?.title?.textContent).toBe('Первая');
    expect(document.activeElement).toBe(row(elements.list, 0)?.button);
  });

  it('leaving the field saves the title but does not pull the focus back', () => {
    const listener = vi.fn<(item: TodoItem, title: string) => void>();
    view.onEdit(listener);
    view.beginEdit(first);
    const input = editInput(0);
    if (input === null) {
      throw new Error('edit field not opened');
    }
    input.value = 'Сохранённое';
    const elsewhere = document.createElement('button');
    document.body.append(elsewhere);
    elsewhere.focus();
    input.dispatchEvent(new Event('blur'));

    expect(listener).toHaveBeenCalledWith(first, 'Сохранённое');
    expect(view.isEditing()).toBe(false);
    expect(document.activeElement).toBe(elsewhere);
  });

  it('an empty or unchanged title is not reported', () => {
    const listener = vi.fn<(item: TodoItem, title: string) => void>();
    view.onEdit(listener);

    view.beginEdit(first);
    const firstInput = editInput(0);
    if (firstInput === null) {
      throw new Error('edit field not opened');
    }
    firstInput.value = '   ';
    press(firstInput, 'Enter');
    expect(listener).not.toHaveBeenCalled();
    expect(view.isEditing()).toBe(false);

    view.beginEdit(second);
    const secondInput = editInput(1);
    if (secondInput === null) {
      throw new Error('edit field not opened');
    }
    secondInput.value = 'Вторая';
    press(secondInput, 'Enter');
    expect(listener).not.toHaveBeenCalled();
  });

  it('endEdit closes the edit without saving', () => {
    const listener = vi.fn<(item: TodoItem, title: string) => void>();
    view.onEdit(listener);
    view.beginEdit(second);
    view.endEdit();
    view.endEdit();

    expect(view.isEditing()).toBe(false);
    expect(listener).not.toHaveBeenCalled();
    expect(row(elements.list, 1)?.title?.textContent).toBe('Вторая');
  });

  it('a re-render during the edit keeps the field and the typed text', () => {
    view.beginEdit(first);
    const input = editInput(0);
    if (input === null) {
      throw new Error('edit field not opened');
    }
    input.value = 'Недописанное';

    view.render([first, second]);
    view.render([second, first]);
    view.render([first, second]);

    expect(view.isEditing()).toBe(true);
    expect(editInput(0)).toBe(input);
    expect(input.value).toBe('Недописанное');
  });

  it('a re-render that drops the editing task closes the edit', () => {
    const listener = vi.fn<(item: TodoItem, title: string) => void>();
    view.onEdit(listener);
    view.beginEdit(first);
    const input = editInput(0);
    if (input === null) {
      throw new Error('edit field not opened');
    }
    input.value = 'Не сохранится';

    view.render([second]);

    expect(view.isEditing()).toBe(false);
    expect(listener).not.toHaveBeenCalled();
    expect(elements.list.querySelector('.todo-edit')).toBeNull();
  });

  it('beginEdit on another task saves the first one', () => {
    const listener = vi.fn<(item: TodoItem, title: string) => void>();
    view.onEdit(listener);
    view.beginEdit(first);
    const input = editInput(0);
    if (input === null) {
      throw new Error('edit field not opened');
    }
    input.value = 'Первая (правка)';

    view.beginEdit(second);

    expect(listener).toHaveBeenCalledWith(first, 'Первая (правка)');
    expect(editInput(0)).toBeNull();
    expect(editInput(1)?.value).toBe('Вторая');
    expect(view.isEditing()).toBe(true);
  });

  it('beginEdit of a task that is not rendered does nothing', () => {
    view.beginEdit(makeItem('Нет в списке'));

    expect(view.isEditing()).toBe(false);
  });
});
