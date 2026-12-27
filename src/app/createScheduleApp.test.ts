import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { ToastMessage } from '../ui/toastView';
import type { ScheduleApp, ScheduleAppDependencies } from './createScheduleApp';
import { createScheduleApp } from './createScheduleApp';
import type { VisibilitySource } from '../services/visibility';
import type { Clock } from '../services/clock';
import type { Ticker } from '../services/ticker';
import type { ParseIssue, Timeline } from '../domain/types';
import type { PastEvent } from '../domain/timeline';
import { formatTime } from '../domain/schedule';

class FakeClock implements Clock {
  current: Date;
  constructor(now?: Date) {
    this.current = now ?? new Date(2026, 11, 15, 12, 0, 0);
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
    const cb = this.lastCallback;
    this.lastCallback = null;
    cb?.();
  }

  cancel() {
    this.cancelCalls++;
    this.lastCallback = null;
  }
}

describe('createScheduleApp', () => {
  let clock: FakeClock;
  let ticker: RecordingTicker;
  let storageLoadMock: ReturnType<typeof vi.fn>;
  let storageSaveMock: ReturnType<typeof vi.fn>;
  let viewRenderMock: ReturnType<typeof vi.fn>;
  let viewSetStorageWarningMock: ReturnType<typeof vi.fn>;
  let textarea: HTMLTextAreaElement;
  let page: { hidden: boolean; listeners: Set<() => void>; addEventListener(type: string, listener: () => void): void; removeEventListener(type: string, listener: () => void): void };
  let app: ScheduleApp;

  function makeDeps(overrides?: Partial<ScheduleAppDependencies>): ScheduleAppDependencies {
    return {
      input: textarea,
      storage: {
        load: storageLoadMock as () => string | null,
        save: storageSaveMock as (text: string) => boolean,
      },
      clock,
      ticker,
      view: {
        render: viewRenderMock as (timeline: Timeline, issues: readonly ParseIssue[]) => void,
        setStorageWarning: viewSetStorageWarningMock as (visible: boolean) => void,
      },
      page: page as VisibilitySource,
      ...overrides,
    };
  }

  beforeEach(() => {
    textarea = document.createElement('textarea');
    clock = new FakeClock();
    ticker = new RecordingTicker();
    storageLoadMock = vi.fn().mockReturnValue(null);
    storageSaveMock = vi.fn().mockReturnValue(true);
    viewRenderMock = vi.fn();
    viewSetStorageWarningMock = vi.fn();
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
    app = createScheduleApp(makeDeps());
  });

  afterEach(() => {
    app.stop();
    document.body.innerHTML = '';
  });

  it('start() with legacy raw text: the text goes into the textarea, renders, and storage is re-saved in the new format', () => {
    // Часы фиксированы на 12:00 — оба события ещё впереди; лишние пробелы нормализуются.
    storageLoadMock.mockReturnValue('🍽   13:00 обед\n🌙 21:00 спать');
    app.start();

    expect(textarea.value).toBe('🍽 13:00 обед\n🌙 21:00 спать');
    expect(viewRenderMock).toHaveBeenCalled();

    const timeline = viewRenderMock.mock.calls[0]![0] as Timeline;
    expect(timeline.entries.length).toBe(2);
    expect(timeline.next?.event.label).toBe('обед');
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(storageSaveMock).toHaveBeenCalledWith(
      JSON.stringify([
        { icon: '🍽', title: 'обед', time: '13:00' },
        { icon: '🌙', title: 'спать', time: '21:00' },
      ]),
    );
    expect(viewSetStorageWarningMock).toHaveBeenCalledWith(false);
  });

  it('start() with legacy text containing a problem line keeps the text as is and does not re-save', () => {
    const legacy = '🍽 13:00 обед\nзавтрак';
    storageLoadMock.mockReturnValue(legacy);
    app.start();

    expect(textarea.value).toBe(legacy);
    expect(storageSaveMock).not.toHaveBeenCalled();
    expect((viewRenderMock.mock.calls[0]![1] as readonly ParseIssue[]).length).toBe(1);
  });

  it('start() with stored records rebuilds the textarea text from them and does not save', () => {
    storageLoadMock.mockReturnValue(
      JSON.stringify([
        { icon: '🌅', title: 'встать', time: '09:00' },
        { icon: '', title: 'обед', time: '13:00' },
      ]),
    );
    app.start();

    expect(textarea.value).toBe('🌅 09:00 встать\n13:00 обед');
    expect(storageSaveMock).not.toHaveBeenCalled();

    const timeline = viewRenderMock.mock.calls[0]![0] as Timeline;
    expect(timeline.entries.map((entry) => entry.event.label)).toEqual(['обед']);
  });

  it('events that already passed today are not shown: they are not moved to tomorrow', () => {
    storageLoadMock.mockReturnValue('🌅 09:00 встать\n🍽 13:00 обед\n🌙 21:00 спать');
    app.start();

    const timeline = viewRenderMock.mock.calls[0]![0] as Timeline;
    expect(timeline.entries.map((entry) => entry.event.label)).toEqual(['обед', 'спать']);
  });

  it('after the last event of the day passed the list is empty and next is null', () => {
    storageLoadMock.mockReturnValue('🌅 09:00 встать\n🍽 13:00 обед');
    clock.current = new Date(2026, 11, 15, 13, 30, 0, 0);
    app.start();
    viewRenderMock.mockClear();

    clock.current = new Date(2026, 11, 15, 21, 30, 0, 0);
    ticker.fire();

    const timeline = viewRenderMock.mock.calls[0]![0] as Timeline;
    expect(timeline.entries).toHaveLength(0);
    expect(timeline.next).toBeNull();
  });

  it('start() with load() returning null leaves the textarea empty, renders and does not save', () => {
    app.start();
    expect(textarea.value).toBe('');
    expect(viewRenderMock).toHaveBeenCalled();
    expect(storageSaveMock).not.toHaveBeenCalled();
  });

  it('an input event saves the recognized lines as {icon, title, time}; problem lines are not saved', () => {
    app.start();
    viewRenderMock.mockClear();
    storageSaveMock.mockClear();

    textarea.value = '🌅   9:05  подъём\nзавтрак\n10:00 завтрак';
    textarea.dispatchEvent(new Event('input'));

    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(storageSaveMock).toHaveBeenCalledWith(
      JSON.stringify([
        { icon: '🌅', title: 'подъём', time: '09:05' },
        { icon: '', title: 'завтрак', time: '10:00' },
      ]),
    );
    expect(viewSetStorageWarningMock).toHaveBeenLastCalledWith(false);
    expect(viewRenderMock).toHaveBeenCalled();

    const issues = viewRenderMock.mock.calls[0]![1] as readonly ParseIssue[];
    expect(issues.length).toBe(1);
    expect(issues[0]!.line).toBe(2);
  });

  it('an invalid line produces issues', () => {
    app.start();
    viewRenderMock.mockClear();

    textarea.value = '09:00\n🍽 13:00 обед';
    textarea.dispatchEvent(new Event('input'));

    const issues = viewRenderMock.mock.calls[0]![1] as readonly ParseIssue[];
    expect(issues.length).toBe(1);
    expect(issues[0]!.line).toBe(1);

    const timeline = viewRenderMock.mock.calls[0]![0] as Timeline;
    expect(timeline.entries.length).toBe(1);
    expect(timeline.next?.event.time.minute).toBe(0);
  });

  it('storage.save returning false → view.setStorageWarning(true)', () => {
    app.start();
    viewRenderMock.mockClear();
    storageSaveMock.mockReturnValue(false);

    textarea.value = 'new text';
    textarea.dispatchEvent(new Event('input'));

    expect(viewSetStorageWarningMock).toHaveBeenCalledWith(true);
  });

  it('tick scheduling: at 12:00:30.000 ticker.schedule receives delay 30_100', () => {
    clock.current = new Date(2026, 11, 15, 12, 0, 30, 0);
    app.start();

    expect(ticker.lastDelay).toBe(30_100);
  });

  it('after ticker.fire() with clock moved to 13:30, next is "спать"', () => {
    const savedText = '🌅 09:00 встать\n🍽 13:00 обед\n🌙 21:00 спать';
    storageLoadMock.mockReturnValue(savedText);
    app.start();
    viewRenderMock.mockClear();

    clock.current = new Date(2026, 11, 15, 13, 30, 0, 0);
    ticker.fire();

    const timeline = viewRenderMock.mock.calls[0]![0] as Timeline;
    expect(timeline.next?.event.label).toBe('спать');
  });

  it('every refresh() calls ticker.schedule again (and ticker.cancel was called before it)', () => {
    app.start();
    const initialCancelCalls = ticker.cancelCalls;

    viewRenderMock.mockClear();
    textarea.value = '🌅 10:00 завтрак';
    textarea.dispatchEvent(new Event('input'));

    expect(ticker.cancelCalls).toBeGreaterThan(initialCancelCalls);
    expect(ticker.lastCallback).not.toBeNull();
  });

  it('visibilitychange with hidden === false triggers render', () => {
    app.start();
    viewRenderMock.mockClear();

    page.hidden = false;
    for (const listener of page.listeners) {
      listener();
    }

    expect(viewRenderMock).toHaveBeenCalled();
  });

  it('visibilitychange with hidden === true does not trigger render', () => {
    app.start();
    viewRenderMock.mockClear();

    page.hidden = true;
    for (const listener of page.listeners) {
      listener();
    }

    expect(viewRenderMock).not.toHaveBeenCalled();
  });

  it('stop(): afterwards input event and visibilitychange no longer trigger render, and ticker.cancel called', () => {
    app.start();
    viewRenderMock.mockClear();
    const initialCancelCalls = ticker.cancelCalls;

    app.stop();

    textarea.value = 'new';
    textarea.dispatchEvent(new Event('input'));
    expect(viewRenderMock).not.toHaveBeenCalled();

    page.hidden = false;
    for (const listener of page.listeners) {
      listener();
    }
    expect(viewRenderMock).not.toHaveBeenCalled();

    expect(ticker.cancelCalls).toBeGreaterThan(initialCancelCalls);
  });

  it('start() after stop() works again', () => {
    app.start();
    app.stop();
    viewRenderMock.mockClear();

    app.start();
    expect(viewRenderMock).toHaveBeenCalled();
  });

  it('calling start() twice does not duplicate subscriptions', () => {
    app.start();
    app.start();

    viewRenderMock.mockClear();
    const initialCallCount = viewRenderMock.mock.calls.length;

    textarea.value = '🌅 10:00 завтрак';
    textarea.dispatchEvent(new Event('input'));

    expect(viewRenderMock.mock.calls.length).toBe(initialCallCount + 1);
  });
});

describe('createScheduleApp: event started toast', () => {
  let clock: FakeClock;
  let ticker: RecordingTicker;
  let input: HTMLTextAreaElement;
  let stored: string;
  let show: Mock<(message: ToastMessage) => void>;
  let app: ScheduleApp;

  const type = (value: string): void => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };

  /** Граница минуты на 100 мс позже наступления — как приходит настоящий тик. */
  const at = (hour: number, minute: number): Date => new Date(2026, 11, 15, hour, minute, 0, 100);

  function startApp(withToast: boolean): ScheduleApp {
    const deps: ScheduleAppDependencies = {
      input,
      storage: { load: () => stored, save: () => true },
      clock,
      ticker,
      view: { render: () => undefined, setStorageWarning: () => undefined },
    };
    const created = createScheduleApp(withToast ? { ...deps, toast: { show } } : deps);
    created.start();
    return created;
  }

  beforeEach(() => {
    clock = new FakeClock(new Date(2026, 11, 15, 8, 59, 0));
    ticker = new RecordingTicker();
    input = document.createElement('textarea');
    stored = '🌅 09:00 встать';
    show = vi.fn<(message: ToastMessage) => void>();
    app = startApp(true);
  });

  afterEach(() => {
    app.stop();
  });

  it('announces the next event once its time has come on the minute tick', () => {
    expect(show).not.toHaveBeenCalled();

    clock.current = at(9, 0);
    ticker.fire();

    expect(show).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledWith({ text: 'Началось: встать' });
  });

  it('announces nothing while the event is still ahead', () => {
    clock.current = new Date(2026, 11, 15, 8, 59, 59, 900);
    ticker.fire();

    expect(show).not.toHaveBeenCalled();
  });

  it('announces nothing at start, even for an event that has just begun', () => {
    app.stop();
    clock.current = new Date(2026, 11, 15, 9, 0, 0, 50);

    app = startApp(true);

    expect(show).not.toHaveBeenCalled();
  });

  it('announces every event once and then falls silent', () => {
    app.stop();
    stored = '🌅 09:00 встать\n🍽 09:05 обед';
    app = startApp(true);

    clock.current = at(9, 0);
    ticker.fire();
    expect(show).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenLastCalledWith({ text: 'Началось: встать' });

    clock.current = at(9, 5);
    ticker.fire();
    expect(show).toHaveBeenCalledTimes(2);
    expect(show).toHaveBeenLastCalledWith({ text: 'Началось: обед' });

    clock.current = at(9, 6);
    ticker.fire();
    expect(show).toHaveBeenCalledTimes(2);
  });

  it('does not announce an event removed before its time', () => {
    type('🌙 21:00 спать');

    clock.current = at(9, 0);
    ticker.fire();

    expect(show).not.toHaveBeenCalled();
  });

  it('a returning page announces an event that began within the window, but not one long past', () => {
    clock.current = new Date(2026, 11, 15, 9, 1, 30, 0);
    app.refresh();
    expect(show).toHaveBeenCalledTimes(1);

    app.stop();
    clock.current = new Date(2026, 11, 15, 8, 59, 0);
    app = startApp(true);
    clock.current = new Date(2026, 11, 15, 9, 10, 0, 0);
    app.refresh();
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('after a restart nothing is announced for an event that passed meanwhile', () => {
    app.stop();
    clock.current = at(9, 0);

    app = startApp(true);
    expect(show).not.toHaveBeenCalled();

    clock.current = at(9, 1);
    ticker.fire();
    expect(show).not.toHaveBeenCalled();
  });

  it('works without toasts', () => {
    app.stop();

    app = startApp(false);
    clock.current = at(9, 0);
    expect(() => ticker.fire()).not.toThrow();
    expect(show).not.toHaveBeenCalled();
  });
});

describe('createScheduleApp: past events', () => {
  let clock: FakeClock;
  let viewRender: Mock<(timeline: Timeline, issues: readonly ParseIssue[], past?: readonly PastEvent[]) => void>;
  let app: ScheduleApp;

  beforeEach(() => {
    clock = new FakeClock(new Date(2026, 11, 15, 14, 0, 0));
    viewRender = vi.fn<(timeline: Timeline, issues: readonly ParseIssue[], past?: readonly PastEvent[]) => void>();
    app = createScheduleApp({
      input: document.createElement('textarea'),
      storage: { load: () => '🌅 09:00 встать\n🍽 13:00 обед\n🌙 21:00 спать', save: () => true },
      clock,
      ticker: new RecordingTicker(),
      view: { render: viewRender, setStorageWarning: () => undefined },
    });
    app.start();
  });

  afterEach(() => {
    app.stop();
  });

  it('renders upcoming events with the past ones of today as the third argument, most recent first', () => {
    const [timeline, issues, past] = viewRender.mock.calls.at(-1) ?? [];

    expect(issues).toEqual([]);
    expect(timeline?.entries.map((entry) => entry.event.label)).toEqual(['спать']);
    expect(past?.map((entry) => [entry.event.label, formatTime(entry.event.time)])).toEqual([
      ['обед', '13:00'],
      ['встать', '09:00'],
    ]);
  });

  it('as time passes an event moves from the upcoming list to the past block', () => {
    clock.current = new Date(2026, 11, 15, 21, 0, 0, 100);
    app.refresh();

    const [timeline, , past] = viewRender.mock.calls.at(-1) ?? [];
    expect(timeline?.entries).toEqual([]);
    expect(past?.map((entry) => entry.event.label)).toEqual(['спать', 'обед', 'встать']);
  });
});
