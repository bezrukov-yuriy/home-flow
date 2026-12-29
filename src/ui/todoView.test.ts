import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TodoView } from './todoView';
import type { TodoViewElements } from './todoView';
import { createTodoView } from './todoView';
import type { Motion } from './motion';
import { createdAgoText, moveTodo, toggleTodo } from '../domain/todo';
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

    view.render([makeItem('Первая'), makeItem('Вторая', 1)], NOW);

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
    // Новая структура: li → [button.todo-check, span.todo-body, span.todo-actions];
    // .todo-title внутри .todo-body.
    expect(first?.li.children.length).toBe(3);
    expect(first?.li.children[0]).toBe(first?.button);
    const body = first?.li.children[1];
    expect(body?.className).toBe('todo-body');
    const titleSpan = body?.querySelector('.todo-title');
    expect(titleSpan?.className).toBe('todo-title');
    expect(titleSpan?.textContent).toBe('Первая');
    expect(second?.title?.textContent).toBe('Вторая');
  });

  it('a finished task gets class "done" and aria-pressed="true"', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    const task = makeItem('Выполненная');
    const finished = toggleTodo([task], task, NOW);
    const done = finished?.item ?? task;

    view.render([makeItem('Активная'), done], NOW);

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
    view.render([first, second, makeItem('Третья', 2)], NOW);
    const firstBefore = row(elements.list, 0)?.li;
    const secondBefore = row(elements.list, 1)?.li;

    const result = toggleTodo([first, second, makeItem('Третья', 2)], first, NOW);
    view.render(result?.items ?? [], NOW);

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
    view.render([first, second], NOW);
    expect(elements.list.children.length).toBe(2);

    view.render([second], NOW);
    expect(elements.list.children.length).toBe(1);
    expect(row(elements.list, 0)?.title?.textContent).toBe('Вторая');

    view.render([], NOW);
    expect(elements.list.children.length).toBe(0);
  });

  it('render enables the clear button while there are tasks and disables it for an empty list', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    expect(elements.clearButton.disabled).toBe(false);

    view.render([makeItem('Первая')], NOW);
    expect(elements.clearButton.disabled).toBe(false);

    view.render([], NOW);
    expect(elements.clearButton.disabled).toBe(true);

    view.render([makeItem('Вторая')], NOW);
    expect(elements.clearButton.disabled).toBe(false);
  });

  it('renders without a clear button: the daily task list has none', () => {
    const list = document.createElement('ul');
    const storageWarning = document.createElement('p');
    document.body.append(list, storageWarning);
    const view = createTodoView({ list, storageWarning });

    view.render([makeItem('Зарядка')], NOW);
    expect(row(list, 0)?.title?.textContent).toBe('Зарядка');

    view.render([], NOW);
    expect(list.children.length).toBe(0);
  });

  it('a title containing <b>жирный</b> is shown as literal text', () => {
    const elements = makeElements();
    const view = createTodoView(elements);

    view.render([makeItem('<b>жирный</b>')], NOW);

    expect(elements.list.querySelector('b')).toBeNull();
    expect(row(elements.list, 0)?.title?.textContent).toBe('<b>жирный</b>');
  });

  it('itemFor returns the task for a click on the check button, on the title and on the row itself', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    const first = makeItem('Первая');
    const second = makeItem('Вторая', 1);
    view.render([first, second], NOW);

    expect(view.itemFor(row(elements.list, 0)?.button ?? null)).toBe(first);
    expect(view.itemFor(row(elements.list, 0)?.title ?? null)).toBe(first);
    expect(view.itemFor(row(elements.list, 0)?.li ?? null)).toBe(first);
    expect(view.itemFor(row(elements.list, 1)?.button ?? null)).toBe(second);
    expect(view.itemFor(row(elements.list, 1)?.title ?? null)).toBe(second);
  });

  it('itemFor returns null for a click outside the task rows', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    view.render([makeItem('Первая')], NOW);

    expect(view.itemFor(elements.list)).toBeNull();
    expect(view.itemFor(document.body)).toBeNull();
    expect(view.itemFor(null)).toBeNull();
  });

  it('itemFor follows the task to its new row after re-render, for the title as well as the button', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    const first = makeItem('Первая');
    const second = makeItem('Вторая', 1);
    view.render([first, second], NOW);

    const result = toggleTodo([first, second], first, NOW);
    view.render(result?.items ?? [], NOW);

    expect(view.itemFor(row(elements.list, 1)?.button ?? null)).toBe(result?.item);
    expect(view.itemFor(row(elements.list, 1)?.title ?? null)).toBe(result?.item);
    expect(view.itemFor(row(elements.list, 1)?.li ?? null)).toBe(result?.item);
    expect(view.itemFor(row(elements.list, 0)?.button ?? null)).toBe(second);
  });

  it('focusCheck moves focus to the check button of the task', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    const second = makeItem('Вторая', 1);
    view.render([makeItem('Первая'), second], NOW);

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

    view.render([], NOW);
    expect(emptyState.hidden).toBe(false);
    // Сообщение — сосед списка: список остаётся пустым, его дети — только задачи.
    expect(elements.list.children.length).toBe(0);
    expect(elements.list.nextElementSibling).toBe(emptyState);

    view.render([makeItem('Первая')], NOW);
    expect(emptyState.hidden).toBe(true);

    view.render([], NOW);
    expect(emptyState.hidden).toBe(false);
  });

  it('works without the empty-state element: the list is simply empty', () => {
    const view = createTodoView(makeElements());

    expect(() => view.render([], NOW)).not.toThrow();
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
    view.render([first, second], NOW);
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
    view.render([doneTask, second], NOW);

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
    view.render([first, second, third], NOW);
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
    // .todo-body — второй ребёнок li; input внутри него вместо .todo-title.
    const body = elements.list.children[0]?.querySelector('.todo-body');
    expect(body?.querySelector('input.todo-edit')).toBe(input);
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
    // После Enter: .todo-body — второй ребёнок li, внутри него .todo-title.
    const body = elements.list.children[0]?.querySelector('.todo-body');
    expect(body?.querySelector('.todo-title')?.className).toBe('todo-title');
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

    view.render([first, second], NOW);
    view.render([second, first], NOW);
    view.render([first, second], NOW);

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

    view.render([second], NOW);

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

describe('createTodoView: подпись возраста', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('структура: span.todo-created внутри .todo-body сразу после .todo-title; внутри подписи svg.icon с data-icon="clock" и aria-hidden="true", текст равен createdAgoText(item, NOW); атрибута hidden нет', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    const item = makeItem('Первая');
    view.render([item], NOW);

    const li = elements.list.children[0] as HTMLElement;
    const body = li.querySelector('.todo-body');
    expect(body).not.toBeNull();
    const title = body?.querySelector('.todo-title');
    expect(title).not.toBeNull();
    const created = body?.querySelector('.todo-created');
    expect(created).not.toBeNull();
    // .todo-created идёт сразу после .todo-title внутри .todo-body.
    expect(body?.children[0]).toBe(title);
    expect(body?.children[1]).toBe(created);

    const icon = created?.querySelector('svg.icon');
    expect(icon).not.toBeNull();
    expect(icon?.getAttribute('data-icon')).toBe('clock');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');

    const expectedText = createdAgoText(item, NOW);
    expect(created?.textContent).toBe(expectedText);
    expect((created as HTMLSpanElement | null)?.hidden).toBe(false);
  });

  it('возраст: makeItem("Задача", 5) → "5 минут назад"; задача созданная 3 часа назад → "3 часа назад"; 2 суток назад → "2 дня назад"', () => {
    const elements = makeElements();
    const view = createTodoView(elements);

    const item5 = makeItem('Задача', 5);
    const item3h = makeItem('Три часа', 180);
    const item2d = makeItem('Два дня', 2 * 24 * 60);
    view.render([item5, item3h, item2d], NOW);

    const lines = [...elements.list.querySelectorAll<HTMLLIElement>('.todo')];
    expect(lines[0]?.querySelector('.todo-created')?.textContent).toBe('5 минут назад');
    expect(lines[1]?.querySelector('.todo-created')?.textContent).toBe('3 часа назад');
    expect(lines[2]?.querySelector('.todo-created')?.textContent).toBe('2 дня назад');
  });

  it('некорректная dateStart ("" и "не дата") → created.hidden === true, текст пустой, иконка при этом остаётся в DOM', () => {
    const elements = makeElements();
    const view = createTodoView(elements);

    const emptyDate = { check: false, title: 'Пустая дата', dateStart: '', dateEnd: '' };
    const badDate = { check: false, title: 'Битая дата', dateStart: 'не дата', dateEnd: '' };
    view.render([emptyDate, badDate], NOW);

    const lines = [...elements.list.querySelectorAll<HTMLLIElement>('.todo')];
    const created0 = lines[0]?.querySelector('.todo-created') as HTMLSpanElement | null;
    const created1 = lines[1]?.querySelector('.todo-created') as HTMLSpanElement | null;
    expect(created0?.hidden).toBe(true);
    expect(created0?.textContent).toBe('');
    expect(created0?.querySelector('svg')).not.toBeNull();
    expect(created1?.hidden).toBe(true);
    expect(created1?.textContent).toBe('');
    expect(created1?.querySelector('svg')).not.toBeNull();
  });

  it('выполненная задача: подпись скрыта и без подсветки, даже когда она старше двух суток; updateAges её не показывает', () => {
    const elements = makeElements();
    const view = createTodoView(elements);

    const done = { ...makeItem('Выполненная', 3 * 24 * 60), check: true, dateEnd: NOW.toISOString() };
    view.render([done], NOW);

    const created = elements.list.querySelector('.todo-created') as HTMLSpanElement | null;
    expect(created?.hidden).toBe(true);
    expect(created?.textContent).toBe('');
    expect(created?.getAttribute('data-age')).toBeNull();

    view.updateAges(new Date(NOW.getTime() + 60_000));

    expect(elements.list.querySelector('.todo-created')).toBe(created);
    expect(created?.hidden).toBe(true);
    expect(created?.getAttribute('data-age')).toBeNull();
  });

  it('отметка скрывает подпись, снятие отметки возвращает её (toggleTodo создаёт новый объект — строка строится заново)', () => {
    const elements = makeElements();
    const view = createTodoView(elements);

    const open = makeItem('Первая', 5);
    view.render([open], NOW);
    expect(elements.list.querySelector<HTMLSpanElement>('.todo-created')?.hidden).toBe(false);

    const done = toggleTodo([open], open, NOW)?.item ?? open;
    view.render([done], NOW);
    expect(elements.list.children[0]?.classList.contains('done')).toBe(true);
    expect(elements.list.querySelector<HTMLSpanElement>('.todo-created')?.hidden).toBe(true);

    const reopened = toggleTodo([done], done, NOW)?.item ?? open;
    view.render([reopened], NOW);
    expect(elements.list.children[0]?.classList.contains('done')).toBe(false);
    const created = elements.list.querySelector<HTMLSpanElement>('.todo-created');
    expect(created?.hidden).toBe(false);
    expect(created?.textContent).toBe('5 минут назад');
  });

  it('updateAges(now): после render текст "только что"; запомнить ссылки на li и на .todo-created; вызвать updateAges(new Date(NOW.getTime() + 5 * 60_000)) → текст "5 минут назад", ссылки те же (строки не перестроены), порядок детей li тот же', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    const item = makeItem('Первая');
    view.render([item], NOW);

    const li = elements.list.children[0] as HTMLElement;
    const created = li.querySelector('.todo-created') as HTMLSpanElement;
    expect(created.textContent).toBe('только что');

    const later = new Date(NOW.getTime() + 5 * 60_000);
    view.updateAges(later);

    expect(created.textContent).toBe('5 минут назад');
    // Та же строка и та же ячейка .todo-created.
    expect(elements.list.children[0]).toBe(li);
    expect(li.querySelector('.todo-created')).toBe(created);
    // Порядок детей тот же.
    expect(li.children.length).toBe(3);
  });

  it('updateAges не прерывает правку: beginEdit(item), затем view.updateAges(...) → input.todo-edit по-прежнему в DOM вместо названия, подпись на месте', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    const item = makeItem('Первая');
    view.render([item], NOW);

    view.beginEdit(item);
    const input = elements.list.children[0]?.querySelector<HTMLInputElement>('.todo-edit');
    expect(input).not.toBeNull();

    const later = new Date(NOW.getTime() + 5 * 60_000);
    view.updateAges(later);

    // Правка не прервана.
    expect(view.isEditing()).toBe(true);
    expect(elements.list.children[0]?.querySelector('.todo-edit')).toBe(input);
    // Подпись на месте.
    const body = elements.list.children[0]?.querySelector('.todo-body');
    const created = body?.querySelector('.todo-created');
    expect(created?.textContent).toBe('5 минут назад');
  });

  it('itemFor(spanTodoCreated) возвращает задачу строки; isTitle(spanTodoCreated) → false', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    const item = makeItem('Первая');
    view.render([item], NOW);

    const li = elements.list.children[0] as HTMLElement;
    const body = li.querySelector('.todo-body') as HTMLElement;
    const created = body.querySelector('.todo-created') as HTMLElement;

    expect(view.itemFor(created)).toBe(item);
    expect(view.isTitle(created)).toBe(false);
  });

  it('updateAges после того, как строка удалена (render без неё) не бросает и не влияет на остальные', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    const first = makeItem('Первая');
    const second = makeItem('Вторая');
    view.render([first, second], NOW);

    const secondLi = elements.list.children[1] as HTMLElement;
    const secondCreated = secondLi.querySelector('.todo-created') as HTMLElement;

    // Удаляем первую задачу из рендера.
    view.render([second], NOW);

    // updateAges без первой задачи — не бросает.
    expect(() => view.updateAges(NOW)).not.toThrow();
    // Вторая задача обновлена.
    expect(secondCreated.textContent).toBe('только что');
    // Первая строка удалена из DOM.
    expect(elements.list.children.length).toBe(1);
  });
});

describe('createTodoView: подсветка возраста', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  function createdOf(list: HTMLElement, index: number): HTMLSpanElement | null {
    return list.children[index]?.querySelector<HTMLSpanElement>('.todo-created') ?? null;
  }

  it('после render: моложе суток — без data-age; ровно сутки — без data-age; сутки и минута — warn; ровно двое суток — warn; двое суток и минута — alert', () => {
    const elements = makeElements();
    const view = createTodoView(elements);

    view.render(
      [
        makeItem('Полчаса', 30),
        makeItem('Ровно сутки', 24 * 60),
        makeItem('Сутки и минута', 24 * 60 + 1),
        makeItem('Ровно двое суток', 48 * 60),
        makeItem('Двое суток и минута', 48 * 60 + 1),
      ],
      NOW,
    );

    expect(createdOf(elements.list, 0)?.getAttribute('data-age')).toBeNull();
    expect(createdOf(elements.list, 1)?.getAttribute('data-age')).toBeNull();
    expect(createdOf(elements.list, 2)?.getAttribute('data-age')).toBe('warn');
    expect(createdOf(elements.list, 3)?.getAttribute('data-age')).toBe('warn');
    expect(createdOf(elements.list, 4)?.getAttribute('data-age')).toBe('alert');
  });

  it('updateAges меняет подсветку вместе с текстом, не перестраивая строку: сутки назад normal → через 2 минуты warn → через сутки alert', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    // Задача создана за 23 ч 59 мин до NOW.
    const item = makeItem('Почти сутки', 24 * 60 - 1);
    view.render([item], NOW);

    const created = createdOf(elements.list, 0);
    expect(created?.textContent).toBe('23 часа назад');
    expect(created?.getAttribute('data-age')).toBeNull();

    // Проходит 2 минуты: возраст — сутки и минута.
    view.updateAges(new Date(NOW.getTime() + 2 * 60_000));
    expect(createdOf(elements.list, 0)).toBe(created);
    expect(created?.textContent).toBe('1 день назад');
    expect(created?.getAttribute('data-age')).toBe('warn');

    // Проходят ещё сутки: возраст — двое суток и минута.
    view.updateAges(new Date(NOW.getTime() + 2 * 60_000 + 24 * 60 * 60_000));
    expect(createdOf(elements.list, 0)).toBe(created);
    expect(created?.textContent).toBe('2 дня назад');
    expect(created?.getAttribute('data-age')).toBe('alert');

    // Подпись и подсветка — на одном элементе: иконка часов наследует цвет подписи.
    expect(created?.querySelector('svg.icon[data-icon="clock"]')).not.toBeNull();
  });

  it('updateAges снимает подсветку, когда возраст снова меньше порога (например, переведены часы)', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    const item = makeItem('Старая', 24 * 60 + 30);
    view.render([item], NOW);
    expect(createdOf(elements.list, 0)?.getAttribute('data-age')).toBe('warn');

    view.updateAges(new Date(NOW.getTime() - 60 * 60_000));

    expect(createdOf(elements.list, 0)?.getAttribute('data-age')).toBeNull();
  });

  it('без корректной даты создания подпись скрыта и не подсвечена', () => {
    const elements = makeElements();
    const view = createTodoView(elements);

    view.render(
      [{ check: false, title: 'Пустая дата', dateStart: '', dateEnd: '' }],
      NOW,
    );
    view.updateAges(new Date(NOW.getTime() + 5 * 86_400_000));

    const created = createdOf(elements.list, 0);
    expect(created?.hidden).toBe(true);
    expect(created?.getAttribute('data-age')).toBeNull();
  });

  it('checkButtonFor: кнопка-отметка строки, которой принадлежит цель, — по кнопке, названию и блоку текста; вне строк — null', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    view.render([makeItem('Первая'), makeItem('Вторая', 1)], NOW);
    const first = row(elements.list, 0);
    const second = row(elements.list, 1);
    const body = first?.li.querySelector('.todo-body') ?? null;
    const firstButton = first?.button ?? null;
    const firstTitle = first?.title ?? null;
    const secondButton = second?.button ?? null;
    const secondTitle = second?.title ?? null;
    if (firstButton === null || firstTitle === null || secondButton === null || secondTitle === null || body === null) {
      throw new Error('rows not rendered');
    }

    expect(view.checkButtonFor(firstButton)).toBe(firstButton);
    expect(view.checkButtonFor(firstTitle)).toBe(firstButton);
    expect(view.checkButtonFor(body)).toBe(firstButton);
    expect(view.checkButtonFor(secondTitle)).toBe(secondButton);
    // Кнопка-отметка — не кнопка действия: её клик переключает отметку, а не правит и не удаляет.
    expect(view.actionFor(firstButton)).toBeNull();

    expect(view.checkButtonFor(elements.list)).toBeNull();
    expect(view.checkButtonFor(document.body)).toBeNull();
    expect(view.checkButtonFor(null)).toBeNull();
  });

  it('popCheck: кнопка-отметка задачи получает класс todo-check-pop и теряет его по окончании анимации', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    const item = makeItem('Первая');
    view.render([item], NOW);
    const button = row(elements.list, 0)?.button;
    if (button == null) {
      throw new Error('row not rendered');
    }
    expect(button.classList.contains('todo-check-pop')).toBe(false);

    view.popCheck(item);

    expect(button.classList.contains('todo-check-pop')).toBe(true);

    // Окончание анимации на вложенном элементе (иконке) класс не снимает — только на самой кнопке.
    button.firstElementChild?.dispatchEvent(new Event('animationend', { bubbles: true }));
    expect(button.classList.contains('todo-check-pop')).toBe(true);

    button.dispatchEvent(new Event('animationend', { bubbles: true }));
    expect(button.classList.contains('todo-check-pop')).toBe(false);

    // Перерисовка строку не перестраивает и класс не возвращает.
    view.render([item], NOW);
    expect(row(elements.list, 0)?.button).toBe(button);
    expect(button.classList.contains('todo-check-pop')).toBe(false);
  });

  it('popCheck: задача другой отрисовки (объект, которого нет в списке) ничего не делает', () => {
    const elements = makeElements();
    const view = createTodoView(elements);
    view.render([makeItem('Первая')], NOW);

    expect(() => view.popCheck(makeItem('Неизвестная'))).not.toThrow();

    expect(row(elements.list, 0)?.button?.classList.contains('todo-check-pop')).toBe(false);
  });
});

/** Высота строки в фейковой раскладке. */
const ROW_H = 60;

/**
 * Фейковая раскладка списка: строки стоят одна под другой на высоте ROW_H — и по раскладке (offsetTop),
 * и визуально (getBoundingClientRect). Смещение в `displaced` добавляется только к визуальному
 * положению строки — так выглядит transform перетаскивания или идущая анимация.
 */
function fakeLayout(): { displaced: Map<Element, number> } {
  const displaced = new Map<Element, number>();
  const layoutTop = (element: HTMLElement): number => {
    const parent = element.parentElement;
    return parent === null ? 0 : Array.prototype.indexOf.call(parent.children, element) * ROW_H;
  };
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
    return layoutTop(this);
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return new DOMRect(0, layoutTop(this) + (displaced.get(this) ?? 0), 800, ROW_H - 4);
  });
  return { displaced };
}

/** Записывающая анимация: slideFrom кладёт [элемент, смещение] в slides. */
function recordingMotion(): { motion: Motion; slides: [HTMLElement, number][] } {
  const slides: [HTMLElement, number][] = [];
  const motion: Motion = {
    slideFrom(element, offsetPx) {
      slides.push([element, offsetPx]);
    },
  };
  return { motion, slides };
}

describe('createTodoView: плавный переезд строк (FLIP)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('отметка задачи: строка уезжает вниз с прежнего места, строки под ней подъезжают на её место', () => {
    const elements = makeElements();
    fakeLayout();
    const { motion, slides } = recordingMotion();
    const view = createTodoView(elements, { motion });
    const first = makeItem('Первая');
    const second = makeItem('Вторая', 1);
    const third = makeItem('Третья', 2);
    view.render([first, second, third], NOW);
    // Первая отрисовка: строкам неоткуда ехать.
    expect(slides).toEqual([]);

    const result = toggleTodo([first, second, third], second, NOW);
    view.render(result?.items ?? [], NOW);

    // Порядок: Первая, Третья, Вторая (выполненная). Первая стоит на месте — не едет.
    expect(row(elements.list, 2)?.title?.textContent).toBe('Вторая');
    expect(row(elements.list, 2)?.li.className).toBe('todo done');
    expect(slides).toEqual([
      [row(elements.list, 1)?.li, ROW_H],
      [row(elements.list, 2)?.li, -ROW_H],
    ]);
  });

  it('снятие отметки: строка возвращается к невыполненным — вверх, остальные сдвигаются вниз', () => {
    const elements = makeElements();
    fakeLayout();
    const { motion, slides } = recordingMotion();
    const view = createTodoView(elements, { motion });
    const open = makeItem('Открытая');
    const firstDone = { ...makeItem('Первая выполненная', 1), check: true, dateEnd: NOW.toISOString() };
    const secondDone = { ...makeItem('Вторая выполненная', 2), check: true, dateEnd: new Date(NOW.getTime() + 1000).toISOString() };
    view.render([open, firstDone, secondDone], NOW);
    slides.length = 0;

    // Снятая отметка возвращает задачу в конец невыполненных — перед выполненными.
    const undone = toggleTodo([open, firstDone, secondDone], secondDone, NOW);
    view.render(undone?.items ?? [], NOW);

    expect(elements.list.children.length).toBe(3);
    expect(row(elements.list, 1)?.title?.textContent).toBe('Вторая выполненная');
    expect(slides).toEqual([
      [row(elements.list, 1)?.li, ROW_H],
      [row(elements.list, 2)?.li, -ROW_H],
    ]);
  });

  it('новая задача в начале: остальные строки сдвигаются вниз, новая появляется на месте', () => {
    const elements = makeElements();
    fakeLayout();
    const { motion, slides } = recordingMotion();
    const view = createTodoView(elements, { motion });
    const first = makeItem('Первая');
    const second = makeItem('Вторая', 1);
    view.render([first, second], NOW);
    const firstBefore = row(elements.list, 0)?.li;
    const secondBefore = row(elements.list, 1)?.li;
    slides.length = 0;

    view.render([makeItem('Новая'), first, second], NOW);

    expect(row(elements.list, 1)?.li).toBe(firstBefore);
    expect(row(elements.list, 2)?.li).toBe(secondBefore);
    expect(slides).toEqual([
      [firstBefore, -ROW_H],
      [secondBefore, -ROW_H],
    ]);
  });

  it('удаление: строки ниже подъезжают вверх, строка выше стоит на месте', () => {
    const elements = makeElements();
    fakeLayout();
    const { motion, slides } = recordingMotion();
    const view = createTodoView(elements, { motion });
    const first = makeItem('Первая');
    const second = makeItem('Вторая', 1);
    const third = makeItem('Третья', 2);
    view.render([first, second, third], NOW);
    const thirdBefore = row(elements.list, 2)?.li;
    slides.length = 0;

    view.render([first, third], NOW);

    expect(elements.list.children.length).toBe(2);
    expect(slides).toEqual([[thirdBefore, ROW_H]]);
  });

  it('правка названия: строка перестраивается на том же месте — никуда не едет', () => {
    const elements = makeElements();
    fakeLayout();
    const { motion, slides } = recordingMotion();
    const view = createTodoView(elements, { motion });
    const first = makeItem('Первая');
    const second = makeItem('Вторая', 1);
    view.render([first, second], NOW);
    slides.length = 0;

    // renameTodo даёт новый объект задачи — строка строится заново, на том же месте.
    view.render([{ ...first, title: 'Переименованная' }, second], NOW);

    expect(row(elements.list, 0)?.title?.textContent).toBe('Переименованная');
    expect(slides).toEqual([]);
  });

  it('перестановка: две строки меняются местами плавно, третья стоит', () => {
    const elements = makeElements();
    fakeLayout();
    const { motion, slides } = recordingMotion();
    const view = createTodoView(elements, { motion });
    const first = makeItem('Первая');
    const second = makeItem('Вторая', 1);
    const third = makeItem('Третья', 2);
    view.render([first, second, third], NOW);
    const firstBefore = row(elements.list, 0)?.li;
    const secondBefore = row(elements.list, 1)?.li;
    slides.length = 0;

    view.render([second, first, third], NOW);

    // Те же элементы: строки переиспользуются, только переставляются.
    expect(row(elements.list, 0)?.li).toBe(secondBefore);
    expect(row(elements.list, 1)?.li).toBe(firstBefore);
    // Вставшая выше строка начинает ниже своего нового места (положительное смещение), опустившаяся — выше.
    expect(slides).toEqual([
      [secondBefore, ROW_H],
      [firstBefore, -ROW_H],
    ]);
  });

  it('после перетаскивания строка доезжает только остаток до границы места: едет оттуда, где видна, к раскладке', () => {
    const elements = makeElements();
    const { displaced } = fakeLayout();
    const { motion, slides } = recordingMotion();
    const view = createTodoView(elements, { motion });
    const first = makeItem('Первая');
    const second = makeItem('Вторая', 1);
    view.render([first, second], NOW);
    const firstRow = row(elements.list, 0)?.li;
    const secondRow = row(elements.list, 1)?.li;
    if (firstRow === undefined || secondRow === undefined) {
      throw new Error('rows not rendered');
    }
    // Пользователь утянул первую строку вниз на 45 px (недовёз до границы в 60), вторая сдвинута на её место.
    displaced.set(firstRow, 45);
    displaced.set(secondRow, -ROW_H);
    slides.length = 0;

    view.render([second, first], NOW);

    // Вторая уже там, где встанет, — не едет; первая доезжает 15 px до своего нового места.
    expect(slides).toEqual([[firstRow, 45 - ROW_H]]);
  });

  it('строка, едущая анимацией, продолжает из того места, где видна: повторная отметка не дёргает её', () => {
    const elements = makeElements();
    const { displaced } = fakeLayout();
    const { motion, slides } = recordingMotion();
    const view = createTodoView(elements, { motion });
    const first = makeItem('Первая');
    const second = makeItem('Вторая', 1);
    const third = makeItem('Третья', 2);
    const items = [first, second, third];
    const firstDone = toggleTodo(items, first, NOW);
    view.render(firstDone?.items ?? [], NOW);
    const doneRow = row(elements.list, 2)?.li;
    const thirdRow = row(elements.list, 1)?.li;
    if (doneRow === undefined || thirdRow === undefined) {
      throw new Error('rows not rendered');
    }
    // Первая ещё едет вниз (со своего места в конец списка): видна на 20 px выше места по раскладке.
    displaced.set(doneRow, -20);
    slides.length = 0;

    // Теперь отмечена вторая: строка первой едет дальше — на одно место вверх.
    const secondDone = toggleTodo(firstDone?.items ?? [], second, new Date(NOW.getTime() + 1000));
    view.render(secondDone?.items ?? [], NOW);

    expect(row(elements.list, 1)?.title?.textContent).toBe('Первая');
    expect(row(elements.list, 1)?.li).toBe(doneRow);
    // С того места, где строка видна (строка выше цели и ещё 20 px), а не с места по раскладке.
    expect(slides).toEqual([
      [thirdRow, ROW_H],
      [doneRow, ROW_H - 20],
      // Вторая была первой в списке — её строка едет через два места в конец.
      [row(elements.list, 2)?.li, -2 * ROW_H],
    ]);
  });

  it('две задачи с одним названием: перестроенная строка узнаётся по названию в порядке списка', () => {
    const elements = makeElements();
    fakeLayout();
    const { motion, slides } = recordingMotion();
    const view = createTodoView(elements, { motion });
    const first = makeItem('Одно название');
    const second = makeItem('Одно название', 1);
    const third = makeItem('Третья', 2);
    view.render([first, second, third], NOW);
    slides.length = 0;

    // Отмечена вторая (та же, что в items[1]): её строка едет с её же места — со второго.
    const result = toggleTodo([first, second, third], second, NOW);
    view.render(result?.items ?? [], NOW);

    expect(row(elements.list, 2)?.title?.textContent).toBe('Одно название');
    expect(slides).toEqual([
      [row(elements.list, 1)?.li, ROW_H],
      [row(elements.list, 2)?.li, -ROW_H],
    ]);
  });

  it('сдвиг меньше пикселя не анимируется', () => {
    const elements = makeElements();
    const { displaced } = fakeLayout();
    const { motion, slides } = recordingMotion();
    const view = createTodoView(elements, { motion });
    const first = makeItem('Первая');
    view.render([first], NOW);
    const firstRow = row(elements.list, 0)?.li;
    if (firstRow === undefined) {
      throw new Error('row not rendered');
    }
    displaced.set(firstRow, 0.4);

    view.render([first], NOW);

    expect(slides).toEqual([]);
  });

  it('без анимации (motion не передан) строки встают на места сразу', () => {
    const elements = makeElements();
    fakeLayout();
    const view = createTodoView(elements);
    const first = makeItem('Первая');
    const second = makeItem('Вторая', 1);

    const result = toggleTodo([first, second], first, NOW);
    view.render(result?.items ?? [], NOW);

    expect(row(elements.list, 1)?.li.className).toBe('todo done');
  });

  it('перестановка не уводит фокус: рукоятка после ↑ ↓ остаётся в фокусе', () => {
    const elements = makeElements();
    fakeLayout();
    const { motion } = recordingMotion();
    const view = createTodoView(elements, { motion });
    const first = makeItem('Первая');
    const second = makeItem('Вторая', 1);
    view.render([first, second], NOW);
    const handle = row(elements.list, 0)?.li.querySelector<HTMLElement>('.todo-drag') ?? null;
    if (handle === null) {
      throw new Error('handle not rendered');
    }
    const items = [first, second];
    view.onReorder((item, before) => {
      view.render(moveTodo(items, item, before), NOW);
    });
    handle.focus();

    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));

    expect(row(elements.list, 1)?.title?.textContent).toBe('Первая');
    expect(document.activeElement).toBe(handle);
  });

  it('перерисовка не переставляет строки, стоящие на своих местах: правка с фокусом в поле не прерывается', () => {
    const elements = makeElements();
    const { motion } = recordingMotion();
    const view = createTodoView(elements, { motion });
    const first = makeItem('Первая');
    const second = makeItem('Вторая', 1);
    view.render([first, second], NOW);
    const secondRow = row(elements.list, 1)?.li;
    const firstButton = row(elements.list, 0)?.button;
    if (secondRow === undefined || firstButton == null) {
      throw new Error('rows not rendered');
    }
    const insertBefore = vi.spyOn(elements.list, 'insertBefore');
    view.beginEdit(second);
    const input = secondRow.querySelector('input');
    if (input === null) {
      throw new Error('edit input not rendered');
    }
    expect(document.activeElement).toBe(input);

    // Добавление задачи в начало: новая строка вставлена, остальные не тронуты — фокус остаётся в поле правки.
    view.render([makeItem('Новая'), first, second], NOW);

    expect(insertBefore).toHaveBeenCalledTimes(1);
    expect(insertBefore.mock.calls[0]?.[0]).toBe(row(elements.list, 0)?.li);
    expect(document.activeElement).toBe(input);
    expect(view.isEditing()).toBe(true);
    expect(view.itemFor(input)).toBe(second);
    view.endEdit();
  });
});
