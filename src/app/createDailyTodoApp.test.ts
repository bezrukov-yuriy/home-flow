import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { TodoItem } from '../domain/todo';
import { parseTodos, serializeTodos } from '../domain/todo';
import type { Clock } from '../services/clock';
import type { Ticker } from '../services/ticker';
import type { TodoView } from '../ui/todoView';
import { createTodoView } from '../ui/todoView';
import { createDailyTodoApp, MIDNIGHT_GRACE_MS } from './createTodoApp';
import type { DailyTodoApp, DailyTodoAppDependencies } from './createTodoApp';

class FakeClock implements Clock {
  current: Date;
  constructor(now?: Date) {
    this.current = now ?? NOON;
  }
  now() {
    return this.current;
  }
}

class RecordingTicker implements Ticker {
  lastCallback: (() => void) | null = null;
  lastDelay: number | null = null;
  cancelCalls = 0;

  schedule(callback: () => void, delayMs: number) {
    this.lastCallback = callback;
    this.lastDelay = delayMs;
  }

  fire() {
    const callback = this.lastCallback;
    this.lastCallback = null;
    callback?.();
  }

  cancel() {
    this.cancelCalls++;
    this.lastCallback = null;
  }
}

/** Полдень 15 декабря: задачи, выполненные в этот день, ещё отмечены. */
const NOON = new Date(2026, 11, 15, 12, 0, 0);
/** Секунда после полуночи следующего дня. */
const NEXT_DAY = new Date(2026, 11, 16, 0, 0, 1);
const DAY_MS = 86_400_000;

/** Выполненная задача: dateEnd — заданный момент, dateStart — часом раньше. */
function done(title: string, dateEnd: Date): TodoItem {
  return {
    check: true,
    title,
    dateStart: new Date(dateEnd.getTime() - 3_600_000).toISOString(),
    dateEnd: dateEnd.toISOString(),
  };
}

/** Невыполненная задача, созданная в полдень. */
function openTask(title: string): TodoItem {
  return { check: false, title, dateStart: NOON.toISOString(), dateEnd: '' };
}

describe('createDailyTodoApp', () => {
  let clock: FakeClock;
  let ticker: RecordingTicker;
  let storageLoadMock: Mock<() => string | null>;
  let storageSaveMock: Mock<(text: string) => boolean>;
  let viewRenderMock: Mock<(items: readonly TodoItem[]) => void>;
  let viewItemForMock: Mock<(target: EventTarget | null) => TodoItem | null>;
  let viewFocusCheckMock: Mock<(item: TodoItem) => void>;
  let viewSetStorageWarningMock: Mock<(visible: boolean) => void>;
  let confirmMock: Mock<(message: string) => boolean>;
  let input: HTMLInputElement;
  let addButton: HTMLButtonElement;
  /** Кнопка «Очистить всё» — только для проверки, что ежедневный список её игнорирует; в зависимостях её нет. */
  let clearButton: HTMLButtonElement;
  let list: HTMLElement;
  let page: {
    hidden: boolean;
    listeners: Set<() => void>;
    addEventListener(type: string, listener: () => void): void;
    removeEventListener(type: string, listener: () => void): void;
  };
  let app: DailyTodoApp;

  function makeDeps(overrides?: Partial<DailyTodoAppDependencies>): DailyTodoAppDependencies {
    const view: TodoView = {
      render: viewRenderMock,
      itemFor: viewItemForMock,
      focusCheck: viewFocusCheckMock,
      actionFor: () => null,
      isTitle: () => false,
      isEditing: () => false,
      beginEdit: () => undefined,
      endEdit: () => undefined,
      onEdit: () => undefined,
      onReorder: () => undefined,
      setStorageWarning: viewSetStorageWarningMock,
    };
    return {
      input,
      addButton,
      list,
      storage: { load: storageLoadMock, save: storageSaveMock },
      clock,
      view,
      ticker,
      page,
      ...overrides,
    };
  }

  /** Задачи из последней записи в хранилище. */
  function lastSaved(): readonly TodoItem[] | null {
    const last = storageSaveMock.mock.calls.at(-1);
    return last === undefined ? null : parseTodos(last[0]);
  }

  /** Последний список, отданный представлению. */
  function lastRendered(): readonly TodoItem[] | undefined {
    return viewRenderMock.mock.calls.at(-1)?.[0];
  }

  /** Событие visibilitychange на странице: его получают все слушатели. */
  function visibilityChange(): void {
    for (const listener of page.listeners) {
      listener();
    }
  }

  beforeEach(() => {
    document.body.innerHTML = '';
    input = document.createElement('input');
    addButton = document.createElement('button');
    clearButton = document.createElement('button');
    list = document.createElement('ul');
    document.body.append(input, addButton, list);
    clock = new FakeClock();
    ticker = new RecordingTicker();
    storageLoadMock = vi.fn<() => string | null>().mockReturnValue(null);
    storageSaveMock = vi.fn<(text: string) => boolean>().mockReturnValue(true);
    viewRenderMock = vi.fn<(items: readonly TodoItem[]) => void>();
    viewItemForMock = vi.fn<(target: EventTarget | null) => TodoItem | null>().mockReturnValue(null);
    viewFocusCheckMock = vi.fn<(item: TodoItem) => void>();
    viewSetStorageWarningMock = vi.fn<(visible: boolean) => void>();
    confirmMock = vi.fn<(message: string) => boolean>().mockReturnValue(true);
    page = {
      hidden: false,
      listeners: new Set<() => void>(),
      addEventListener(type: string, listener: () => void) {
        if (type === 'visibilitychange') {
          page.listeners.add(listener);
        }
      },
      removeEventListener(type: string, listener: () => void) {
        if (type === 'visibilitychange') {
          page.listeners.delete(listener);
        }
      },
    };
    app = createDailyTodoApp(makeDeps());
  });

  afterEach(() => {
    app.stop();
    document.body.innerHTML = '';
  });

  it('start() unchecks tasks done on another day, saves and renders the list', () => {
    const yesterday = done('Вчера', new Date(2026, 11, 14, 18, 30));
    const today = done('Сегодня', new Date(2026, 11, 15, 9, 0));
    storageLoadMock.mockReturnValue(serializeTodos([yesterday, today]));

    app.start();

    const expected = [{ ...yesterday, check: false, dateEnd: '' }, today];
    expect(app.items()).toEqual(expected);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(lastSaved()).toEqual(expected);
    expect(lastRendered()).toEqual(expected);
  });

  it('start() keeps an old task instead of deleting it: daily tasks are never pruned', () => {
    const ancient = done('Давняя', new Date(2026, 11, 1, 9, 0));
    storageLoadMock.mockReturnValue(serializeTodos([ancient]));

    app.start();

    expect(app.items()).toEqual([{ ...ancient, check: false, dateEnd: '' }]);
  });

  it('start() saves nothing when every check was set today', () => {
    const today = done('Сегодня', new Date(2026, 11, 15, 0, 0));
    const open = openTask('Открытая');
    storageLoadMock.mockReturnValue(serializeTodos([today, open]));

    app.start();

    expect(app.items()).toEqual([open, today]);
    expect(storageSaveMock).not.toHaveBeenCalled();
  });

  it('start() with nothing saved or unreadable storage renders an empty list and waits for midnight anyway', () => {
    app.start();

    expect(app.items()).toEqual([]);
    expect(lastRendered()).toEqual([]);

    app.stop();
    storageLoadMock.mockReturnValue('не JSON');
    app.start();

    expect(app.items()).toEqual([]);
    expect(storageSaveMock).not.toHaveBeenCalled();
    expect(ticker.lastCallback).not.toBeNull();
  });

  it('start() waits for the next midnight', () => {
    clock.current = new Date(2026, 11, 15, 23, 59, 0);

    app.start();

    expect(ticker.lastDelay).toBe(60_000 + MIDNIGHT_GRACE_MS);
  });

  it('the timer after midnight unchecks yesterday’s tasks, saves, renders and waits for the next midnight', () => {
    const doneToday = done('Сегодня', new Date(2026, 11, 15, 10, 0));
    storageLoadMock.mockReturnValue(serializeTodos([doneToday]));
    app.start();
    storageSaveMock.mockClear();
    viewRenderMock.mockClear();

    clock.current = NEXT_DAY;
    ticker.fire();

    expect(app.items()).toEqual([{ ...doneToday, check: false, dateEnd: '' }]);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(lastSaved()).toEqual(app.items());
    expect(lastRendered()).toEqual(app.items());
    expect(ticker.lastDelay).toBe(DAY_MS - 1_000 + MIDNIGHT_GRACE_MS);
  });

  it('the timer within the same day changes nothing and keeps waiting for midnight', () => {
    const doneToday = done('Сегодня', new Date(2026, 11, 15, 10, 0));
    storageLoadMock.mockReturnValue(serializeTodos([doneToday]));
    app.start();
    storageSaveMock.mockClear();
    viewRenderMock.mockClear();

    // Таймер сработал, но смены суток ещё не было.
    clock.current = new Date(2026, 11, 15, 23, 59, 59);
    ticker.fire();

    expect(app.items()).toEqual([doneToday]);
    expect(storageSaveMock).not.toHaveBeenCalled();
    expect(viewRenderMock).not.toHaveBeenCalled();
    expect(ticker.lastCallback).not.toBeNull();
  });

  it('returning to the page after midnight unchecks yesterday’s tasks; a hidden page is left alone', () => {
    const doneToday = done('Сегодня', new Date(2026, 11, 15, 10, 0));
    storageLoadMock.mockReturnValue(serializeTodos([doneToday]));
    app.start();
    storageSaveMock.mockClear();

    visibilityChange();
    expect(storageSaveMock).not.toHaveBeenCalled();

    clock.current = NEXT_DAY;
    page.hidden = true;
    visibilityChange();
    expect(app.items()).toEqual([doneToday]);

    page.hidden = false;
    visibilityChange();

    expect(app.items()).toEqual([{ ...doneToday, check: false, dateEnd: '' }]);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
  });

  it('refresh() before start() does nothing', () => {
    app.refresh();

    expect(storageLoadMock).not.toHaveBeenCalled();
    expect(ticker.lastCallback).toBeNull();
  });

  it('refresh() in the same day changes nothing; in a new day it unchecks, saves and renders', () => {
    const doneToday = done('Сегодня', new Date(2026, 11, 15, 10, 0));
    storageLoadMock.mockReturnValue(serializeTodos([doneToday]));
    app.start();
    storageSaveMock.mockClear();
    viewRenderMock.mockClear();

    app.refresh();
    expect(storageSaveMock).not.toHaveBeenCalled();

    clock.current = NEXT_DAY;
    app.refresh();

    expect(app.items()).toEqual([{ ...doneToday, check: false, dateEnd: '' }]);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(lastRendered()).toEqual(app.items());
  });

  it('a task checked in the evening stays checked until the day changes', () => {
    const task = openTask('Зарядка');
    storageLoadMock.mockReturnValue(serializeTodos([task]));
    app.start();

    clock.current = new Date(2026, 11, 15, 23, 59);
    viewItemForMock.mockReturnValue(app.items()[0] ?? null);
    list.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(app.items()).toEqual([{ ...task, check: true, dateEnd: clock.current.toISOString() }]);

    clock.current = NEXT_DAY;
    ticker.fire();

    expect(app.items()).toEqual([task]);
  });

  it('has no "clear all": even a clear button passed in the dependencies is ignored, the tasks stay', () => {
    const task = done('Сегодня', new Date(2026, 11, 15, 10, 0));
    storageLoadMock.mockReturnValue(serializeTodos([task]));
    const withButton = createDailyTodoApp(
      makeDeps({ clearButton, confirmDialog: { confirm: confirmMock } }),
    );
    withButton.start();
    storageSaveMock.mockClear();

    clearButton.click();

    expect(confirmMock).not.toHaveBeenCalled();
    expect(withButton.items()).toEqual([task]);
    expect(storageSaveMock).not.toHaveBeenCalled();
  });

  it('adding a task works like in the regular list: first in the list, saved and rendered', () => {
    app.start();

    input.value = '  Зарядка  ';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

    const added = app.items()[0];
    expect(added).toEqual({ check: false, title: 'Зарядка', dateStart: NOON.toISOString(), dateEnd: '' });
    expect(input.value).toBe('');
    expect(lastSaved()).toEqual([added]);
    expect(lastRendered()).toEqual([added]);
  });

  it('a failed save shows the storage warning after the reset', () => {
    storageLoadMock.mockReturnValue(serializeTodos([done('Сегодня', new Date(2026, 11, 15, 10, 0))]));
    app.start();
    storageSaveMock.mockReturnValue(false);

    clock.current = NEXT_DAY;
    app.refresh();

    expect(viewSetStorageWarningMock).toHaveBeenLastCalledWith(true);
  });

  it('stop(): the timer is cancelled and the page is no longer watched; a late timer changes nothing', () => {
    app.start();
    const lateCallback = ticker.lastCallback;
    expect(page.listeners.size).toBe(1);

    app.stop();

    expect(ticker.cancelCalls).toBe(1);
    expect(page.listeners.size).toBe(0);

    lateCallback?.();

    expect(storageSaveMock).not.toHaveBeenCalled();
  });

  it('calling start() twice does not duplicate subscriptions', () => {
    app.start();
    app.start();

    expect(page.listeners.size).toBe(1);
  });

  it('with the real view: the reset removes the "done" mark from the rows', () => {
    const storageWarning = document.createElement('p');
    document.body.append(storageWarning);
    // Кнопки «Очистить всё» в представлении нет — и представление работает без неё.
    const wired = createDailyTodoApp(makeDeps({ view: createTodoView({ list, storageWarning }) }));
    storageLoadMock.mockReturnValue(serializeTodos([done('Сегодня', new Date(2026, 11, 15, 10, 0))]));

    wired.start();
    expect(list.querySelector('.todo.done')).not.toBeNull();

    clock.current = NEXT_DAY;
    wired.refresh();

    expect(list.querySelector('.todo.done')).toBeNull();
    expect(list.querySelector('.todo-check')?.getAttribute('aria-pressed')).toBe('false');
    expect(storageWarning.hidden).toBe(true);

    wired.stop();
  });
});
