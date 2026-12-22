import { afterEach, describe, expect, it } from 'vitest';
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

function makeElements(): TodoViewElements {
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
    expect(first?.button?.textContent).toBe('✓');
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
