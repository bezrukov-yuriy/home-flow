import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { HistoryApp, HistoryAppDependencies } from './createHistoryApp';
import { HISTORY_APP_MESSAGES, HISTORY_CAPTURE_DELAY_MS, createHistoryApp } from './createHistoryApp';
import type { HistoryVersion } from '../domain/dataHistory';
import { HISTORY_TIERS, readHistory } from '../domain/dataHistory';
import { formatMoment } from '../domain/format';
import type { Clock } from '../services/clock';
import { createKeyValueStorage, createStorageChanges, createTrackedStorage } from '../services/storage';
import type { HistoryStorage, KeyValueStorage, StorageChanges } from '../services/storage';
import type { Ticker } from '../services/ticker';
import type { Undo } from './createUndo';

const NOW = new Date(2026, 11, 22, 12, 0, 0);
const MINUTE = 60_000;
const KEYS = ['day-schedule', 'todo-list', 'daily-list', 'shopping-list'];
const SCHEDULE = '[{"icon":"🌅","title":"встать","time":"09:00"}]';
const TODOS = '[{"check":false,"title":"Купить молоко","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""}]';
const OTHER_TODOS = '[{"check":false,"title":"Полить цветы","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""}]';
const THIRD_TODOS = '[{"check":false,"title":"Позвонить врачу","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""}]';
/** Данные браузера: расписание и задачи; покупок нет (ключа нет — в снимке null). */
const LOCAL_DATA = { 'day-schedule': SCHEDULE, 'todo-list': TODOS, 'daily-list': '[]' };

class FakeClock implements Clock {
  current: Date = NOW;

  now() {
    return this.current;
  }

  /** Сдвигает часы на минуты вперёд. */
  advance(minutes: number): void {
    this.current = new Date(this.current.getTime() + minutes * MINUTE);
  }
}

class RecordingTicker implements Ticker {
  lastCallback: (() => void) | null = null;
  lastDelay: number | null = null;
  scheduleCalls = 0;

  schedule(callback: () => void, delayMs: number) {
    this.scheduleCalls += 1;
    this.lastCallback = callback;
    this.lastDelay = delayMs;
  }

  cancel() {
    this.lastCallback = null;
  }

  /** Выполняет отложенный вызов — как таймер по истечении задержки. */
  fire() {
    const callback = this.lastCallback;
    this.lastCallback = null;
    callback?.();
  }
}

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    getItem(key) {
      return data.get(key) ?? null;
    },
    setItem(key, value) {
      data.set(key, value);
    },
    removeItem(key) {
      data.delete(key);
    },
    key(index) {
      return Array.from(data.keys())[index] ?? null;
    },
    clear() {
      data.clear();
    },
  };
}

describe('createHistoryApp', () => {
  let mem: Storage;
  let changes: StorageChanges;
  let tracked: Storage;
  let clock: FakeClock;
  let ticker: RecordingTicker;
  let cell: { text: string | null; saveOk: boolean };
  let saveHistory: Mock<HistoryStorage['save']>;
  let historyStorage: HistoryStorage;
  let view: {
    render: Mock<(versions: readonly HistoryVersion[], now: Date, current: ReadonlyMap<string, string | null> | null) => void>;
    open: Mock<() => void>;
    close: Mock<() => void>;
    isOpen: Mock<() => boolean>;
    onRestore: Mock<(listener: (version: HistoryVersion) => void) => () => void>;
  };
  let onRestored: Mock<() => void>;
  let undo: Undo;
  let push: Mock<Undo['push']>;
  let app: HistoryApp;

  function makeDeps(overrides?: Partial<HistoryAppDependencies>): HistoryAppDependencies {
    return {
      keys: KEYS,
      // Наблюдаемое хранилище поверх памяти: запись по ключу сама сообщает об изменении.
      storage: createKeyValueStorage(() => tracked),
      changes,
      history: historyStorage,
      clock,
      ticker,
      view,
      onRestored,
      undo,
      ...overrides,
    };
  }

  function seed(texts: Record<string, string>): void {
    for (const [key, text] of Object.entries(texts)) {
      mem.setItem(key, text);
    }
  }

  /** Действие пользователя: запись в наблюдаемое хранилище — приложение узнаёт о ней сигналом. */
  function userWrites(key: string, text: string): void {
    tracked.setItem(key, text);
  }

  /** История, как она сохранена в хранилище. */
  function savedHistory() {
    return readHistory(cell.text, KEYS);
  }

  beforeEach(() => {
    mem = createMemoryStorage();
    changes = createStorageChanges();
    tracked = createTrackedStorage(mem, changes);
    clock = new FakeClock();
    ticker = new RecordingTicker();
    cell = { text: null, saveOk: true };
    saveHistory = vi.fn((text: string) => {
      if (!cell.saveOk) {
        return false;
      }
      cell.text = text;
      return true;
    });
    historyStorage = { load: () => cell.text, save: saveHistory };
    view = {
      render: vi.fn(),
      open: vi.fn(),
      close: vi.fn(),
      isOpen: vi.fn(() => false),
      onRestore: vi.fn((listener) => {
        restoreListener = listener;
        return () => {
          restoreListener = null;
        };
      }),
    };
    onRestored = vi.fn();
    push = vi.fn<Undo['push']>();
    undo = { push, undo: vi.fn(() => false), clear: vi.fn(), canUndo: vi.fn(() => false) };
    app = createHistoryApp(makeDeps());
  });

  afterEach(() => {
    app.stop();
  });

  let restoreListener: ((version: HistoryVersion) => void) | null = null;

  /**
   * Три состояния: исходное замечено при запуске, затем два изменения — через минуту и через пять
   * минут после него. Через 13 минут после запуска версия «10 минут назад» — первое изменение.
   */
  function threeStates(): void {
    seed(LOCAL_DATA);
    app.start();
    clock.advance(1);
    userWrites('todo-list', OTHER_TODOS);
    ticker.fire();
    clock.advance(4);
    userWrites('todo-list', THIRD_TODOS);
    ticker.fire();
    clock.advance(8);
  }

  it('start notices the current state as a sealed snapshot; the modification time stays unknown', () => {
    seed(LOCAL_DATA);

    app.start();

    const history = savedHistory();
    expect(history.snapshots.length).toBe(1);
    expect(history.snapshots[0]?.at).toBe(NOW.getTime());
    expect(history.snapshots[0]?.sealed).toBe(true);
    expect(history.snapshots[0]?.data.get('todo-list')).toBe(TODOS);
    expect(history.snapshots[0]?.data.get('shopping-list')).toBeNull();
    expect(history.updatedAt).toBeNull();
    expect(app.lastModifiedAt()).toBeNull();
    expect(saveHistory).toHaveBeenCalledTimes(1);
  });

  it('a second start changes nothing: the current state is already the latest snapshot', () => {
    seed(LOCAL_DATA);
    app.start();

    app.start();

    expect(savedHistory().snapshots.length).toBe(1);
  });

  it('start keeps the saved history and notices a change made while the app was stopped', () => {
    seed(LOCAL_DATA);
    app.start();
    app.stop();
    userWrites('todo-list', OTHER_TODOS);

    app.start();

    const history = savedHistory();
    // Исходное состояние (сохранённый снимок) и изменённое, замеченное при запуске.
    expect(history.snapshots.length).toBe(2);
    expect(history.snapshots[1]?.sealed).toBe(true);
    expect(history.snapshots[1]?.data.get('todo-list')).toBe(OTHER_TODOS);
    // Когда прошло изменение, приложение не видело: время остаётся неизвестным.
    expect(history.updatedAt).toBeNull();
  });

  it('a write to a config key schedules one deferred snapshot taken after all the keys are written', () => {
    seed(LOCAL_DATA);
    app.start();
    const before = cell.text;

    userWrites('todo-list', OTHER_TODOS);

    expect(ticker.scheduleCalls).toBe(1);
    expect(ticker.lastDelay).toBe(HISTORY_CAPTURE_DELAY_MS);
    // До срабатывания таймера история прежняя.
    expect(cell.text).toBe(before);

    ticker.fire();

    const history = savedHistory();
    expect(history.snapshots.length).toBe(2);
    expect(history.snapshots[1]?.data.get('todo-list')).toBe(OTHER_TODOS);
    expect(history.snapshots[1]?.sealed).toBe(false);
    expect(history.updatedAt).toBe(NOW.getTime());
    expect(app.lastModifiedAt()).toBe(NOW.getTime());
  });

  it('several keys written in a row produce one snapshot with all of them', () => {
    seed(LOCAL_DATA);
    app.start();

    userWrites('todo-list', OTHER_TODOS);
    userWrites('day-schedule', '[]');
    // Отложенный снимок один: последнее расписание заменило прежнее.
    expect(ticker.scheduleCalls).toBe(2);
    ticker.fire();

    const history = savedHistory();
    expect(history.snapshots.length).toBe(2);
    expect(history.snapshots[1]?.data.get('todo-list')).toBe(OTHER_TODOS);
    expect(history.snapshots[1]?.data.get('day-schedule')).toBe('[]');
  });

  it('a write to a key outside the data keys is ignored', () => {
    seed(LOCAL_DATA);
    app.start();

    tracked.setItem('active-tab', 'todo');

    expect(ticker.scheduleCalls).toBe(0);
  });

  it('changes within a minute supplement the latest snapshot instead of adding one', () => {
    seed(LOCAL_DATA);
    app.start();
    clock.advance(1);
    userWrites('todo-list', OTHER_TODOS);
    ticker.fire();

    clock.advance(0.5);
    userWrites('todo-list', THIRD_TODOS);
    ticker.fire();

    const history = savedHistory();
    expect(history.snapshots.length).toBe(2);
    // Момент снимка — первое изменение, данные — последнее.
    expect(history.snapshots[1]?.at).toBe(NOW.getTime() + MINUTE);
    expect(history.snapshots[1]?.data.get('todo-list')).toBe(THIRD_TODOS);
    expect(history.updatedAt).toBe(NOW.getTime() + MINUTE * 1.5);
  });

  it('a change a minute later adds its own snapshot', () => {
    seed(LOCAL_DATA);
    app.start();
    userWrites('todo-list', OTHER_TODOS);
    ticker.fire();

    clock.advance(1);
    userWrites('todo-list', THIRD_TODOS);
    ticker.fire();

    expect(savedHistory().snapshots.length).toBe(3);
  });

  it('the same data written again changes nothing', () => {
    seed(LOCAL_DATA);
    app.start();
    clock.advance(1);
    userWrites('todo-list', OTHER_TODOS);
    ticker.fire();
    const before = cell.text;
    saveHistory.mockClear();

    clock.advance(1);
    userWrites('todo-list', OTHER_TODOS);
    ticker.fire();

    expect(saveHistory).not.toHaveBeenCalled();
    expect(cell.text).toBe(before);
  });

  it('versions: one per tier — the current data is "same", an older different snapshot is "available", the rest are "missing"', () => {
    threeStates();

    const versions = app.versions();

    expect(versions.map((version) => version.tier.id)).toEqual(HISTORY_TIERS.map((tier) => tier.id));
    const [tenMinutes, oneHour] = versions;
    expect(tenMinutes?.availability).toBe('available');
    expect(tenMinutes?.snapshot?.data.get('todo-list')).toBe(OTHER_TODOS);
    expect(oneHour?.availability).toBe('missing');
    expect(oneHour?.snapshot).toBeNull();
    expect(versions.slice(2).every((version) => version.availability === 'missing')).toBe(true);
  });

  it('versions change with time: an hour later the ten-minute version is the current data', () => {
    threeStates();

    clock.advance(60);
    const versions = app.versions();

    expect(versions[0]?.availability).toBe('same');
    expect(versions[1]?.availability).toBe('same');
    expect(versions[2]?.availability).toBe('missing');
  });

  it('open renders the versions with the current time and the current data for the preview, and opens the window', () => {
    threeStates();

    app.open();

    expect(view.render).toHaveBeenCalledTimes(1);
    expect(view.render.mock.calls[0]?.[1]).toBe(clock.now());
    expect(view.render.mock.calls[0]?.[0].length).toBe(HISTORY_TIERS.length);
    // Предпросмотр в окне сравнивает версии с текущими данными хранилища
    expect(view.render.mock.calls[0]?.[2]).toEqual(new Map(KEYS.map((key) => [key, mem.getItem(key)] as const)));
    expect(view.open).toHaveBeenCalledTimes(1);
  });

  describe('restore', () => {
    it('writes the snapshot values, records a sealed snapshot, closes the window, restarts the tabs and offers undo', () => {
      threeStates();
      const version = app.versions()[0];
      if (version === undefined || version.snapshot === null) {
        throw new Error('версия «10 минут назад» должна быть доступна');
      }

      expect(app.restore(version)).toBe(true);

      // Данные браузера — те, что были в снимке.
      expect(mem.getItem('todo-list')).toBe(OTHER_TODOS);
      expect(mem.getItem('day-schedule')).toBe(SCHEDULE);
      // Покупок в снимке не было: записан пустой текст, а не строка «null».
      expect(mem.getItem('shopping-list')).toBe('');
      // Восстановленное состояние — явной снимок в конце истории.
      const history = savedHistory();
      const last = history.snapshots[history.snapshots.length - 1];
      expect(last?.sealed).toBe(true);
      expect(last?.data.get('todo-list')).toBe(OTHER_TODOS);
      expect(last?.data.get('shopping-list')).toBe('');
      expect(history.updatedAt).toBe(clock.now().getTime());
      expect(view.close).toHaveBeenCalledTimes(1);
      expect(onRestored).toHaveBeenCalledTimes(1);
    });

    it('the toast names the moment of the version; its «Отменить» returns the data as it was before the restore', () => {
      threeStates();
      const version = app.versions()[0];
      if (version === undefined || version.snapshot === null) {
        throw new Error('версия «10 минут назад» должна быть доступна');
      }

      app.restore(version);

      expect(push).toHaveBeenCalledTimes(1);
      const entry = push.mock.calls[0]?.[0];
      expect(entry?.label).toBe(
        HISTORY_APP_MESSAGES.restored(formatMoment(clock.now(), new Date(version.snapshot.at))),
      );
      expect(entry?.label).toBe('Данные возвращены к версии «сегодня, 12:01»');

      // Отмена: прежние данные возвращаются тем же путём.
      entry?.restore();

      expect(mem.getItem('todo-list')).toBe(THIRD_TODOS);
      const history = savedHistory();
      expect(history.snapshots[history.snapshots.length - 1]?.data.get('todo-list')).toBe(THIRD_TODOS);
      expect(history.snapshots[history.snapshots.length - 1]?.sealed).toBe(true);
      expect(onRestored).toHaveBeenCalledTimes(2);
    });

    it('the deferred snapshot caused by its own write adds nothing', () => {
      threeStates();
      const version = app.versions()[0];
      if (version === undefined || version.snapshot === null) {
        throw new Error('версия «10 минут назад» должна быть доступна');
      }
      app.restore(version);
      const afterRestore = cell.text;

      // Запись восстановленных данных запланировала снимок — он находит те же данные.
      ticker.fire();

      expect(cell.text).toBe(afterRestore);
    });

    it('a missing or same version returns false and changes nothing', () => {
      threeStates();
      const before = cell.text;

      for (const version of app.versions()) {
        if (version.availability !== 'available') {
          expect(app.restore(version)).toBe(false);
        }
      }

      expect(cell.text).toBe(before);
      expect(view.close).not.toHaveBeenCalled();
      expect(onRestored).not.toHaveBeenCalled();
      expect(push).not.toHaveBeenCalled();
    });

    it('a failed write leaves the history untouched and reports failure', () => {
      threeStates();
      const version = app.versions()[0];
      if (version === undefined) {
        throw new Error('версия «10 минут назад» должна быть доступна');
      }
      app.stop();
      app = createHistoryApp(
        makeDeps({
          storage: {
            readAll: () => new Map(KEYS.map((key) => [key, mem.getItem(key)] as const)),
            writeAll: () => false,
          },
        }),
      );
      // История та же, что сохранена: версия снова доступна.
      app.start();
      const again = app.versions()[0];
      if (again === undefined || again.availability !== 'available') {
        throw new Error('версия «10 минут назад» должна быть доступна');
      }
      const before = cell.text;

      expect(app.restore(again)).toBe(false);

      expect(cell.text).toBe(before);
      expect(view.close).not.toHaveBeenCalled();
    });

    it('without undo connected nothing is offered', () => {
      app.stop();
      app = createHistoryApp(makeDeps({ undo: undefined }));
      threeStates();
      const version = app.versions()[0];
      if (version === undefined) {
        throw new Error('версия «10 минут назад» должна быть доступна');
      }

      expect(app.restore(version)).toBe(true);

      expect(push).not.toHaveBeenCalled();
      expect(onRestored).toHaveBeenCalledTimes(1);
    });

    it('the window\'s «Вернуть» restores the chosen version', () => {
      threeStates();
      const version = app.versions()[0];
      if (version === undefined || restoreListener === null) {
        throw new Error('представление не подписано на восстановление');
      }

      restoreListener(version);

      expect(mem.getItem('todo-list')).toBe(OTHER_TODOS);
      expect(onRestored).toHaveBeenCalledTimes(1);
    });

    it('nothing is restored while the app is stopped', () => {
      threeStates();
      const version = app.versions()[0];
      if (version === undefined) {
        throw new Error('версия «10 минут назад» должна быть доступна');
      }
      app.stop();

      expect(app.restore(version)).toBe(false);

      expect(mem.getItem('todo-list')).toBe(THIRD_TODOS);
    });
  });

  it('unavailable storage: no snapshot is taken and nothing is restored', () => {
    seed(LOCAL_DATA);
    app.stop();
    const broken: KeyValueStorage = {
      readAll: () => null,
      writeAll: () => false,
    };
    app = createHistoryApp(makeDeps({ storage: broken }));

    app.start();
    userWrites('todo-list', OTHER_TODOS);
    ticker.fire();

    expect(savedHistory().snapshots.length).toBe(0);
    expect(app.versions().every((version) => version.availability === 'missing')).toBe(true);
  });

  it('a failed history save does not break the app: the history lives in memory', () => {
    seed(LOCAL_DATA);
    cell.saveOk = false;

    app.start();
    clock.advance(1);
    userWrites('todo-list', OTHER_TODOS);
    ticker.fire();

    expect(cell.text).toBeNull();
    expect(app.lastModifiedAt()).toBe(NOW.getTime() + MINUTE);
    expect(app.versions().length).toBe(HISTORY_TIERS.length);
  });

  it('stop unsubscribes: later writes schedule nothing; a new start works', () => {
    seed(LOCAL_DATA);
    app.start();
    app.stop();

    userWrites('todo-list', OTHER_TODOS);
    expect(ticker.scheduleCalls).toBe(0);
    expect(restoreListener).toBeNull();

    app.start();
    expect(savedHistory().snapshots.length).toBe(2);
    expect(restoreListener).not.toBeNull();
  });

  it('start is idempotent and stop without start is harmless', () => {
    app.stop();

    app.start();
    const listener = restoreListener;
    app.start();

    expect(restoreListener).toBe(listener);
    expect(view.onRestore).toHaveBeenCalledTimes(1);
  });
});
