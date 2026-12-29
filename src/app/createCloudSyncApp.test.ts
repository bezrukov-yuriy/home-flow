import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { CloudSyncApp, CloudSyncAppDependencies } from './createCloudSyncApp';
import { CLOUD_SYNC_DELAY_MS, CLOUD_SYNC_MESSAGES, createCloudSyncApp } from './createCloudSyncApp';
import { parseSyncAnchor, serializeSyncAnchor, syncStatusLabel } from '../domain/cloudSync';
import { buildConfigObject } from '../domain/config';
import type { AppConfig } from '../domain/config';
import { NO_NETWORK_MESSAGE } from '../domain/serviceError';
import type { AuthEvent, AuthUser, ServiceFailure, SyncStatus } from '../domain/types';
import type { AuthService } from '../services/authService';
import type { Clock } from '../services/clock';
import type { CloudConfigResult, CloudSaveSuccess } from '../services/cloudConfigService';
import { createKeyValueStorage, createStorageChanges, createSyncAnchorStorage, createTodoStorage, createTrackedStorage } from '../services/storage';
import type { KeyValueStorage, StorageChanges, SyncAnchorStorage } from '../services/storage';
import type { Ticker } from '../services/ticker';
import type { SyncChoice } from '../ui/cloudSyncView';
import type { SyncConflictInfo } from '../domain/cloudSync';

const NOW = new Date(2026, 11, 22, 12, 0, 0);
const KEYS = ['day-schedule', 'todo-list', 'daily-list', 'shopping-list'];
const SCHEDULE = '[{"icon":"🌅","title":"встать","time":"09:00"}]';
const OTHER_SCHEDULE = '[{"icon":"🚿","title":"душ","time":"08:00"}]';
const TODOS = '[{"check":false,"title":"Купить молоко","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""}]';
const OTHER_TODOS = '[{"check":false,"title":"Полить цветы","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""}]';
/** Данные браузера: расписание и задачи. */
const LOCAL_DATA = { 'day-schedule': SCHEDULE, 'todo-list': TODOS, 'daily-list': '[]', 'shopping-list': '' };
/** Другие данные: как если бы их ввели на другом устройстве. */
const CLOUD_DATA = { 'day-schedule': OTHER_SCHEDULE, 'todo-list': OTHER_TODOS, 'daily-list': '[]', 'shopping-list': '' };
const ALICE: AuthUser = { id: 'user-alice', email: 'alice@example.test' };
const BOB: AuthUser = { id: 'user-bob', email: 'bob@example.test' };

type SaveResult = CloudSaveSuccess | ServiceFailure;

/** Версия облачной конфигурации, которую сервер называет после сохранения. */
const SAVE_UPDATED_AT = '2026-12-22T09:00:00.000Z';

function saved(): CloudSaveSuccess {
  return { ok: true, updatedAt: SAVE_UPDATED_AT };
}

/** Даёт событиям и микрозадачам завершиться, не продвигая отложенное сохранение. */
function settle(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });
}

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
}

/** Промис, который разрешает тест. */
function deferred<T>(): Deferred<T> {
  const holder: { resolve?: (value: T) => void } = {};
  const promise = new Promise<T>((resolve) => {
    holder.resolve = resolve;
  });
  return {
    promise,
    resolve(value) {
      holder.resolve?.(value);
    },
  };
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

class FakeClock implements Clock {
  current: Date = NOW;
  now() {
    return this.current;
  }
}

class RecordingTicker implements Ticker {
  lastCallback: (() => void) | null = null;
  lastDelay: number | null = null;
  /** Сколько раз сохранение было назначено: каждое изменение назначает его заново (debounce). */
  scheduleCalls = 0;
  cancelCalls = 0;

  schedule(callback: () => void, delayMs: number) {
    this.scheduleCalls += 1;
    this.lastCallback = callback;
    this.lastDelay = delayMs;
  }

  cancel() {
    this.cancelCalls += 1;
    this.lastCallback = null;
  }

  /** Выполняет отложенный вызов — как таймер по истечении задержки. */
  fire() {
    const callback = this.lastCallback;
    this.lastCallback = null;
    callback?.();
  }
}

class FakeAuthService implements AuthService {
  session: AuthUser | null = null;
  readonly listeners = new Set<(event: AuthEvent) => void>();
  readonly getSession = vi.fn<() => Promise<AuthUser | null>>(async () => this.session);
  readonly onAuthStateChange = vi.fn<(listener: (event: AuthEvent) => void) => () => void>((listener) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  });
  readonly signUp = vi.fn<AuthService['signUp']>();
  readonly signIn = vi.fn<AuthService['signIn']>();
  readonly signOut = vi.fn<AuthService['signOut']>();
  readonly resetPasswordForEmail = vi.fn<AuthService['resetPasswordForEmail']>();
  readonly updatePassword = vi.fn<AuthService['updatePassword']>();

  emit(event: AuthEvent) {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}

/** Объект облачной записи с теми же данными, что собирает buildConfigObject. */
function cloudRecord(texts: Record<string, string>): unknown {
  return buildConfigObject(new Map(Object.entries(texts)), NOW);
}

/** Снимок хранилища, который приложение читает перед сохранением. */
function localSnapshot(texts: Record<string, string>): AppConfig {
  return buildConfigObject(
    new Map(KEYS.map((key) => [key, texts[key] ?? null] as const)),
    NOW,
  );
}

function fetchOk(config: unknown, updatedAt: string | null = null): CloudConfigResult {
  return { ok: true, config, updatedAt };
}

function fetchFails(network: boolean): ServiceFailure {
  return { ok: false, error: { code: null, message: null, network } };
}

function saveFails(network: boolean): ServiceFailure {
  return { ok: false, error: { code: null, message: 'Failed to fetch', network } };
}

describe('createCloudSyncApp', () => {
  let mem: Storage;
  let changes: StorageChanges;
  let storage: KeyValueStorage;
  let clock: FakeClock;
  let ticker: RecordingTicker;
  let auth: FakeAuthService;
  let fetchUserConfig: Mock<(userId: string) => Promise<CloudConfigResult>>;
  let saveUserConfig: Mock<(userId: string, config: AppConfig) => Promise<SaveResult>>;
  let view: {
    setAccount: Mock<(user: AuthUser | null) => void>;
    setStatus: Mock<(status: SyncStatus) => void>;
    setError: Mock<(message: string | null) => void>;
    askConflict: Mock<(info: SyncConflictInfo) => Promise<SyncChoice | null>>;
  };
  let onApplied: Mock<() => void>;
  let app: CloudSyncApp;

  function makeDeps(overrides?: Partial<CloudSyncAppDependencies>): CloudSyncAppDependencies {
    return {
      keys: KEYS,
      storage,
      changes,
      auth,
      cloud: { fetchUserConfig, saveUserConfig },
      clock,
      ticker,
      view,
      onApplied,
      ...overrides,
    };
  }

  /** Заполняет хранилище браузера до запуска приложения. */
  function seed(texts: Record<string, string>): void {
    expect(storage.writeAll(new Map(Object.entries(texts)))).toBe(true);
  }

  /** Действие пользователя: приложение вкладки записало значение по ключу конфигурации. */
  function userWrites(key: string, text: string): void {
    const textStorage = createTodoStorage(key, () => createTrackedStorage(mem, changes));
    expect(textStorage.save(text)).toBe(true);
  }

  /** Запускает приложение с восстановленной сессией и дожидается сверки данных с облаком. */
  async function startSignedIn(user: AuthUser = ALICE): Promise<void> {
    auth.session = user;
    app.start();
    await settle();
  }

  /** Что было отдано в облако последним. */
  function lastSaved(): AppConfig | undefined {
    return saveUserConfig.mock.calls.at(-1)?.[1];
  }

  function statusIs(status: SyncStatus): void {
    expect(view.setStatus).toHaveBeenLastCalledWith(status);
  }

  beforeEach(() => {
    mem = createMemoryStorage();
    changes = createStorageChanges();
    const getStorage = (): Storage => createTrackedStorage(mem, changes);
    storage = createKeyValueStorage(getStorage);
    clock = new FakeClock();
    ticker = new RecordingTicker();
    auth = new FakeAuthService();
    fetchUserConfig = vi.fn<(userId: string) => Promise<CloudConfigResult>>().mockResolvedValue(fetchOk(null));
    saveUserConfig = vi.fn<(userId: string, config: AppConfig) => Promise<SaveResult>>().mockResolvedValue(saved());
    view = {
      setAccount: vi.fn<(user: AuthUser | null) => void>(),
      setStatus: vi.fn<(status: SyncStatus) => void>(),
      setError: vi.fn<(message: string | null) => void>(),
      askConflict: vi.fn<(info: SyncConflictInfo) => Promise<SyncChoice | null>>().mockResolvedValue(null),
    };
    onApplied = vi.fn<() => void>();
    app = createCloudSyncApp(makeDeps());
  });

  afterEach(() => {
    app.stop();
  });

  describe('start', () => {
    it('without a session: no account, idle status, no cloud requests, and changes are not saved', async () => {
      app.start();
      await settle();

      expect(view.setAccount).toHaveBeenLastCalledWith(null);
      expect(view.setError).toHaveBeenLastCalledWith(null);
      statusIs('idle');
      expect(fetchUserConfig).not.toHaveBeenCalled();

      userWrites('todo-list', TODOS);
      await settle();

      expect(ticker.lastCallback).toBeNull();
      expect(saveUserConfig).not.toHaveBeenCalled();
      statusIs('idle');
    });

    it('a restored session is signed in and its data is compared with the cloud', async () => {
      await startSignedIn();

      expect(view.setAccount).toHaveBeenLastCalledWith(ALICE);
      expect(fetchUserConfig).toHaveBeenCalledTimes(1);
      expect(fetchUserConfig).toHaveBeenCalledWith('user-alice');
    });

    it('a sign-in event that arrives before getSession resolves is not handled twice', async () => {
      const session = deferred<AuthUser | null>();
      auth.getSession.mockReturnValue(session.promise);

      app.start();
      auth.emit({ type: 'signed-in', user: ALICE });
      session.resolve(ALICE);
      await settle();

      expect(fetchUserConfig).toHaveBeenCalledTimes(1);
      expect(view.setAccount).toHaveBeenLastCalledWith(ALICE);
    });

    it('start() twice subscribes once', async () => {
      app.start();
      app.start();
      await settle();

      expect(auth.onAuthStateChange).toHaveBeenCalledTimes(1);
      expect(auth.getSession).toHaveBeenCalledTimes(1);
    });
  });

  describe('data after sign-in', () => {
    it('same data, even with another key order in the cloud JSON: nothing is written or saved', async () => {
      seed(LOCAL_DATA);
      const reordered = { ...LOCAL_DATA, 'day-schedule': '[{"time":"09:00","icon":"🌅","title":"встать"}]' };
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(reordered)));

      await startSignedIn();

      statusIs('idle');
      expect(onApplied).not.toHaveBeenCalled();
      expect(saveUserConfig).not.toHaveBeenCalled();
    });

    it('empty browser and cloud data: the cloud data goes to the browser and the tabs are restarted', async () => {
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(CLOUD_DATA)));

      await startSignedIn();

      expect(mem.getItem('day-schedule')).toBe(OTHER_SCHEDULE);
      expect(mem.getItem('todo-list')).toBe(OTHER_TODOS);
      expect(onApplied).toHaveBeenCalledTimes(1);
      expect(saveUserConfig).not.toHaveBeenCalled();
      statusIs('idle');
    });

    it('the write made by the application itself does not start a save', async () => {
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(CLOUD_DATA)));
      await startSignedIn();

      expect(ticker.lastCallback).toBeNull();
      ticker.fire();
      await settle();

      expect(saveUserConfig).not.toHaveBeenCalled();
    });

    it('a write made while the tabs restart is saved', async () => {
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(CLOUD_DATA)));
      onApplied.mockImplementation(() => {
        userWrites('todo-list', '[{"check":false}]');
      });

      await startSignedIn();
      statusIs('syncing');

      ticker.fire();
      await settle();

      expect(lastSaved()).toEqual(localSnapshot({ ...CLOUD_DATA, 'todo-list': '[{"check":false}]' }));
      statusIs('synced');
    });

    it('no cloud record and browser data: the browser data becomes the cloud configuration', async () => {
      seed(LOCAL_DATA);

      await startSignedIn();

      expect(saveUserConfig).toHaveBeenCalledTimes(1);
      expect(saveUserConfig.mock.calls[0]?.[0]).toBe('user-alice');
      expect(lastSaved()).toEqual(localSnapshot(LOCAL_DATA));
      expect(lastSaved()?.savedAt).toBe(NOW.toISOString());
      statusIs('synced');
    });

    it('a cloud record without data and browser data: the browser data goes to the cloud', async () => {
      seed(LOCAL_DATA);
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord({ 'day-schedule': '', 'todo-list': '[]' })));

      await startSignedIn();

      expect(saveUserConfig).toHaveBeenCalledTimes(1);
      expect(onApplied).not.toHaveBeenCalled();
    });

    it('nothing on either side: no requests besides the read', async () => {
      await startSignedIn();

      expect(saveUserConfig).not.toHaveBeenCalled();
      expect(onApplied).not.toHaveBeenCalled();
      statusIs('idle');
    });

    it('a conflict: the user chooses the cloud → cloud data goes to the browser', async () => {
      seed(LOCAL_DATA);
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(CLOUD_DATA)));
      view.askConflict.mockResolvedValue('cloud');

      await startSignedIn();

      expect(view.askConflict).toHaveBeenCalledTimes(1);
      expect(mem.getItem('day-schedule')).toBe(OTHER_SCHEDULE);
      expect(onApplied).toHaveBeenCalledTimes(1);
      expect(saveUserConfig).not.toHaveBeenCalled();
    });

    it('a conflict: the user chooses the browser → browser data goes to the cloud', async () => {
      seed(LOCAL_DATA);
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(CLOUD_DATA)));
      view.askConflict.mockResolvedValue('local');

      await startSignedIn();

      expect(onApplied).not.toHaveBeenCalled();
      expect(mem.getItem('day-schedule')).toBe(SCHEDULE);
      expect(saveUserConfig).toHaveBeenCalledTimes(1);
      expect(lastSaved()).toEqual(localSnapshot(LOCAL_DATA));
      statusIs('synced');
    });

    it('a conflict left without an answer: nothing changes now, later changes are saved as usual', async () => {
      seed(LOCAL_DATA);
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(CLOUD_DATA)));

      await startSignedIn();

      expect(view.askConflict).toHaveBeenCalledTimes(1);
      expect(onApplied).not.toHaveBeenCalled();
      expect(saveUserConfig).not.toHaveBeenCalled();
      statusIs('idle');

      userWrites('todo-list', OTHER_TODOS);
      ticker.fire();
      await settle();

      expect(saveUserConfig).toHaveBeenCalledTimes(1);
      statusIs('synced');
    });

    it('askConflict receives info with differing sections only and localModifiedAt: newer is cloud when cloud updatedAt is later', async () => {
      seed(LOCAL_DATA);
      const sections = KEYS.map((key) => ({ key, label: key }));
      // Cloud updatedAt is more recent (1 мин назад), localModifiedAt is 2 мин назад → cloud is newer
      const cloudUpdatedAt = new Date(NOW.getTime() - 60_000).toISOString();
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(CLOUD_DATA), cloudUpdatedAt));
      app = createCloudSyncApp(makeDeps({ sections, localModifiedAt: () => NOW.getTime() - 120_000 }));

      await startSignedIn();

      expect(view.askConflict).toHaveBeenCalledTimes(1);
      const info = view.askConflict.mock.calls[0]?.[0];
      expect(info).not.toBeUndefined();
      if (info !== undefined) {
        expect(info.newer).toBe('cloud');
        // Расписание и задачи различаются; ежедневные задачи и покупки равны — их в описании нет.
        expect(info.sections.map((diff) => diff.key)).toEqual(['day-schedule', 'todo-list']);
        for (const diff of info.sections) {
          expect(diff.label).toBe(diff.key);
          expect(diff.changed).toBe(true);
        }
      }
    });

    it('the cloud returns something that is not a configuration of this application: browser data stays', async () => {
      seed(LOCAL_DATA);
      fetchUserConfig.mockResolvedValue(fetchOk({ app: 'other-app', version: 1, data: {} }));

      await startSignedIn();

      statusIs('error');
      expect(view.setError).toHaveBeenLastCalledWith(CLOUD_SYNC_MESSAGES.unreadable);
      expect(mem.getItem('day-schedule')).toBe(SCHEDULE);
      expect(onApplied).not.toHaveBeenCalled();
      expect(saveUserConfig).not.toHaveBeenCalled();
    });

    it('a known key with an invalid value in the cloud is rejected the same way', async () => {
      fetchUserConfig.mockResolvedValue(fetchOk({ app: 'home-flow', version: 1, data: { 'todo-list': 5 } }));

      await startSignedIn();

      statusIs('error');
      expect(view.setError).toHaveBeenLastCalledWith(CLOUD_SYNC_MESSAGES.unreadable);
    });

    it('the cloud cannot be read: offline status, nothing is sent until retry succeeds', async () => {
      seed(LOCAL_DATA);
      fetchUserConfig.mockResolvedValueOnce(fetchFails(true));

      await startSignedIn();

      statusIs('offline');
      expect(view.setError).toHaveBeenLastCalledWith(NO_NETWORK_MESSAGE);

      userWrites('todo-list', OTHER_TODOS);
      await settle();

      expect(ticker.lastCallback).toBeNull();
      expect(saveUserConfig).not.toHaveBeenCalled();

      app.retry();
      await settle();

      expect(fetchUserConfig).toHaveBeenCalledTimes(2);
      expect(onApplied).not.toHaveBeenCalled();
      expect(saveUserConfig).toHaveBeenCalledTimes(1);
      statusIs('synced');
    });

    it('the cloud cannot be read because of a server error: error status', async () => {
      fetchUserConfig.mockResolvedValueOnce(fetchFails(false));

      await startSignedIn();

      statusIs('error');
      expect(view.setError).toHaveBeenLastCalledWith(syncStatusLabel('error'));
    });

    it('browser storage is unavailable: error, no requests to save', async () => {
      const readMock = vi.fn<KeyValueStorage['readAll']>().mockReturnValue(null);
      const writeMock = vi.fn<KeyValueStorage['writeAll']>().mockReturnValue(false);
      app = createCloudSyncApp(makeDeps({ storage: { readAll: readMock, writeAll: writeMock } }));

      await startSignedIn();

      statusIs('error');
      expect(view.setError).toHaveBeenLastCalledWith(CLOUD_SYNC_MESSAGES.storageUnavailable);
      expect(saveUserConfig).not.toHaveBeenCalled();
    });

    it('cloud data cannot be written to browser storage: error, tabs are not restarted', async () => {
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(CLOUD_DATA)));
      const writeMock = vi.fn<KeyValueStorage['writeAll']>().mockReturnValue(false);
      app = createCloudSyncApp(makeDeps({ storage: { readAll: storage.readAll, writeAll: writeMock } }));

      await startSignedIn();

      statusIs('error');
      expect(view.setError).toHaveBeenLastCalledWith(CLOUD_SYNC_MESSAGES.notWritten);
      expect(onApplied).not.toHaveBeenCalled();
    });
  });

  describe('auto-save', () => {
    /** Вход с одинаковыми данными: дальше любое изменение — кандидат на сохранение. */
    async function startInSync(): Promise<void> {
      seed(LOCAL_DATA);
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(LOCAL_DATA)));
      await startSignedIn();
      saveUserConfig.mockClear();
      view.setStatus.mockClear();
    }

    it('the save waits for five seconds after the last change', () => {
      expect(CLOUD_SYNC_DELAY_MS).toBe(5_000);
    });

    it('a change shows "saving" at once and saves the whole snapshot after the delay', async () => {
      await startInSync();

      userWrites('todo-list', OTHER_TODOS);

      statusIs('syncing');
      expect(ticker.lastDelay).toBe(CLOUD_SYNC_DELAY_MS);
      expect(saveUserConfig).not.toHaveBeenCalled();

      ticker.fire();
      await settle();

      expect(saveUserConfig).toHaveBeenCalledTimes(1);
      expect(saveUserConfig.mock.calls[0]?.[0]).toBe('user-alice');
      expect(lastSaved()).toEqual(localSnapshot({ ...LOCAL_DATA, 'todo-list': OTHER_TODOS }));
      statusIs('synced');
      expect(view.setError).toHaveBeenLastCalledWith(null);
    });

    it('changes within the delay are saved by one request with the latest data', async () => {
      await startInSync();

      const scheduled = ticker.scheduleCalls;
      userWrites('todo-list', OTHER_TODOS);
      userWrites('day-schedule', OTHER_SCHEDULE);
      // Каждое изменение назначает сохранение заново: отсчёт идёт от последнего изменения.
      expect(ticker.scheduleCalls).toBe(scheduled + 2);
      expect(saveUserConfig).not.toHaveBeenCalled();
      ticker.fire();
      await settle();

      expect(saveUserConfig).toHaveBeenCalledTimes(1);
      expect(lastSaved()).toEqual(localSnapshot({ ...LOCAL_DATA, 'todo-list': OTHER_TODOS, 'day-schedule': OTHER_SCHEDULE }));
      ticker.fire();
      await settle();
      expect(saveUserConfig).toHaveBeenCalledTimes(1);
    });

    it('a write under a key outside the configuration is ignored', async () => {
      await startInSync();

      userWrites('active-tab', 'todo');

      expect(ticker.lastCallback).toBeNull();
      expect(saveUserConfig).not.toHaveBeenCalled();
    });

    it('a failed save: error status with the generic message; retry saves again', async () => {
      await startInSync();
      saveUserConfig.mockResolvedValueOnce(saveFails(false));

      userWrites('todo-list', OTHER_TODOS);
      ticker.fire();
      await settle();

      statusIs('error');
      expect(view.setError).toHaveBeenLastCalledWith(syncStatusLabel('error'));

      app.retry();
      await settle();

      expect(saveUserConfig).toHaveBeenCalledTimes(2);
      statusIs('synced');
    });

    it('no network: offline status with the no-network message; retry saves again', async () => {
      await startInSync();
      saveUserConfig.mockResolvedValueOnce(saveFails(true));

      userWrites('todo-list', OTHER_TODOS);
      ticker.fire();
      await settle();

      statusIs('offline');
      expect(view.setError).toHaveBeenLastCalledWith(NO_NETWORK_MESSAGE);

      app.retry();
      await settle();

      expect(saveUserConfig).toHaveBeenCalledTimes(2);
      statusIs('synced');
      expect(view.setError).toHaveBeenLastCalledWith(null);
    });

    it('a change made while a save is in flight is saved by a second request', async () => {
      await startInSync();
      const first = deferred<SaveResult>();
      saveUserConfig.mockReturnValueOnce(first.promise);

      userWrites('todo-list', OTHER_TODOS);
      ticker.fire();
      await settle();
      expect(saveUserConfig).toHaveBeenCalledTimes(1);

      userWrites('day-schedule', OTHER_SCHEDULE);
      ticker.fire();
      await settle();
      // Запрос ещё в полёте: второй не начинается.
      expect(saveUserConfig).toHaveBeenCalledTimes(1);
      statusIs('syncing');

      first.resolve(saved());
      await settle();
      statusIs('syncing');

      ticker.fire();
      await settle();

      expect(saveUserConfig).toHaveBeenCalledTimes(2);
      expect(lastSaved()).toEqual(localSnapshot({ ...LOCAL_DATA, 'todo-list': OTHER_TODOS, 'day-schedule': OTHER_SCHEDULE }));
      statusIs('synced');
    });

    it('retry with a request in flight starts no second request', async () => {
      await startInSync();
      const pending = deferred<SaveResult>();
      saveUserConfig.mockReturnValueOnce(pending.promise);

      userWrites('todo-list', OTHER_TODOS);
      ticker.fire();
      await settle();

      app.retry();
      await settle();

      expect(saveUserConfig).toHaveBeenCalledTimes(1);
      pending.resolve(saved());
      await settle();
    });

    it('browser storage became unavailable before the save: error, nothing is sent', async () => {
      seed(LOCAL_DATA);
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(LOCAL_DATA)));
      // При входе хранилище ещё читается, перед сохранением — уже нет.
      const readMock = vi.fn<KeyValueStorage['readAll']>().mockReturnValueOnce(storage.readAll(KEYS)).mockReturnValue(null);
      app = createCloudSyncApp(makeDeps({ storage: { readAll: readMock, writeAll: storage.writeAll } }));
      auth.session = ALICE;
      app.start();
      await settle();
      statusIs('idle');

      userWrites('todo-list', OTHER_TODOS);
      ticker.fire();
      await settle();

      statusIs('error');
      expect(view.setError).toHaveBeenLastCalledWith(CLOUD_SYNC_MESSAGES.storageUnavailable);
      expect(saveUserConfig).not.toHaveBeenCalled();
    });

    it('the snapshot carries the current moment of the clock', async () => {
      await startInSync();

      clock.current = new Date(2026, 11, 22, 18, 30);
      userWrites('todo-list', OTHER_TODOS);
      ticker.fire();
      await settle();

      expect(lastSaved()?.savedAt).toBe(new Date(2026, 11, 22, 18, 30).toISOString());
    });
  });

  describe('account events', () => {
    it('sign-out during a save: the result is ignored, nothing more is sent, browser data stays', async () => {
      await startSignedIn();
      seed(LOCAL_DATA);
      const pending = deferred<SaveResult>();
      saveUserConfig.mockReturnValueOnce(pending.promise);
      userWrites('todo-list', OTHER_TODOS);
      ticker.fire();
      await settle();
      expect(saveUserConfig).toHaveBeenCalledTimes(1);

      auth.emit({ type: 'signed-out', user: null });

      expect(view.setAccount).toHaveBeenLastCalledWith(null);
      statusIs('idle');
      expect(ticker.lastCallback).toBeNull();
      expect(mem.getItem('todo-list')).toBe(OTHER_TODOS);

      pending.resolve(saved());
      await settle();

      statusIs('idle');
      expect(view.setError).toHaveBeenLastCalledWith(null);

      userWrites('day-schedule', OTHER_SCHEDULE);
      await settle();

      expect(saveUserConfig).toHaveBeenCalledTimes(1);
      expect(ticker.lastCallback).toBeNull();
    });

    it('sign-in by event when the application started without a session', async () => {
      app.start();
      await settle();
      seed(LOCAL_DATA);

      auth.emit({ type: 'signed-in', user: ALICE });
      await settle();

      expect(fetchUserConfig).toHaveBeenCalledWith('user-alice');
      expect(saveUserConfig).toHaveBeenCalledTimes(1);
      statusIs('synced');
    });

    it('a repeated sign-in event for the same user changes nothing', async () => {
      await startSignedIn();

      auth.emit({ type: 'signed-in', user: ALICE });
      await settle();

      expect(fetchUserConfig).toHaveBeenCalledTimes(1);
    });

    it('a token refresh changes nothing', async () => {
      await startSignedIn();

      auth.emit({ type: 'token-refreshed', user: ALICE });
      await settle();

      expect(fetchUserConfig).toHaveBeenCalledTimes(1);
      expect(saveUserConfig).not.toHaveBeenCalled();
      expect(view.setAccount).toHaveBeenLastCalledWith(ALICE);
    });

    it('the server answered the delayed session check: a reconciliation that failed without the server starts again', async () => {
      auth.session = ALICE;
      seed(LOCAL_DATA);
      fetchUserConfig.mockResolvedValueOnce(fetchFails(true));

      app.start();
      await settle();

      // Сервера не было: сверка не удалась, данные браузера не тронуты.
      statusIs('offline');
      expect(fetchUserConfig).toHaveBeenCalledTimes(1);
      expect(saveUserConfig).not.toHaveBeenCalled();

      // Сервер снова на связи: сервис авторизации прислал обновление токена того же пользователя.
      auth.emit({ type: 'token-refreshed', user: ALICE });
      await settle();

      expect(fetchUserConfig).toHaveBeenCalledTimes(2);
      expect(view.setError).toHaveBeenLastCalledWith(null);
      statusIs('synced');
    });

    it('the server answered the delayed session check: a save that failed without the server is sent again', async () => {
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(LOCAL_DATA)));
      await startSignedIn();
      saveUserConfig.mockResolvedValueOnce(saveFails(true));

      userWrites('todo-list', OTHER_TODOS);
      ticker.fire();
      await settle();

      statusIs('offline');
      expect(saveUserConfig).toHaveBeenCalledTimes(1);

      auth.emit({ type: 'token-refreshed', user: ALICE });
      await settle();

      expect(saveUserConfig).toHaveBeenCalledTimes(2);
      expect(lastSaved()?.data['todo-list']).toEqual(JSON.parse(OTHER_TODOS));
      statusIs('synced');
      expect(view.setError).toHaveBeenLastCalledWith(null);
    });

    it('the server answered the delayed session check while a save is in flight: no second request', async () => {
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(LOCAL_DATA)));
      await startSignedIn();
      const pending = deferred<SaveResult>();
      saveUserConfig.mockReturnValueOnce(pending.promise);

      userWrites('todo-list', OTHER_TODOS);
      ticker.fire();
      await settle();
      expect(saveUserConfig).toHaveBeenCalledTimes(1);

      auth.emit({ type: 'token-refreshed', user: ALICE });
      await settle();

      expect(saveUserConfig).toHaveBeenCalledTimes(1);

      pending.resolve(saved());
      await settle();

      statusIs('synced');
      expect(saveUserConfig).toHaveBeenCalledTimes(1);
    });

    it('a saved session restored by a token refresh after the start is signed in like a sign-in', async () => {
      // Без сети при запуске getSession не вернул сохранённую сессию; SDK обновил токен, когда сеть появилась.
      app.start();
      await settle();
      seed(LOCAL_DATA);

      auth.emit({ type: 'token-refreshed', user: ALICE });
      await settle();

      expect(view.setAccount).toHaveBeenLastCalledWith(ALICE);
      expect(fetchUserConfig).toHaveBeenCalledWith('user-alice');
      expect(saveUserConfig).toHaveBeenCalledTimes(1);
      statusIs('synced');

      // Повторное обновление токена того же пользователя сеанс не открывает заново.
      auth.emit({ type: 'token-refreshed', user: ALICE });
      await settle();

      expect(fetchUserConfig).toHaveBeenCalledTimes(1);
    });

    it('a password-recovery event opens a session like a sign-in', async () => {
      app.start();
      await settle();

      auth.emit({ type: 'password-recovery', user: ALICE });
      await settle();

      expect(view.setAccount).toHaveBeenLastCalledWith(ALICE);
      expect(fetchUserConfig).toHaveBeenCalledWith('user-alice');
    });

    it('switching to another account: the previous request is ignored', async () => {
      seed(LOCAL_DATA);
      const stale = deferred<CloudConfigResult>();
      fetchUserConfig.mockReturnValueOnce(stale.promise);
      await startSignedIn();
      expect(fetchUserConfig).toHaveBeenCalledTimes(1);

      auth.emit({ type: 'signed-in', user: BOB });
      await settle();

      expect(view.setAccount).toHaveBeenLastCalledWith(BOB);
      expect(fetchUserConfig).toHaveBeenLastCalledWith('user-bob');

      stale.resolve(fetchOk(CLOUD_DATA));
      await settle();

      // Ответ для прежнего аккаунта не перезаписывает данные браузера.
      expect(mem.getItem('day-schedule')).toBe(SCHEDULE);
      expect(onApplied).not.toHaveBeenCalled();
      expect(saveUserConfig).toHaveBeenLastCalledWith('user-bob', expect.anything());
    });
  });

  describe('lifecycle', () => {
    it('stop() unsubscribes from the account and the storage; a pending result is ignored', async () => {
      auth.session = ALICE;
      const pending = deferred<CloudConfigResult>();
      fetchUserConfig.mockReturnValue(pending.promise);
      app.start();
      await settle();
      expect(auth.listeners.size).toBe(1);
      const statusCalls = view.setStatus.mock.calls.length;

      app.stop();

      expect(auth.listeners.size).toBe(0);
      auth.emit({ type: 'signed-out', user: null });
      userWrites('todo-list', OTHER_TODOS);
      expect(view.setStatus).toHaveBeenCalledTimes(statusCalls);
      expect(ticker.lastCallback).toBeNull();

      pending.resolve(fetchOk(CLOUD_DATA));
      await settle();

      expect(view.setStatus).toHaveBeenCalledTimes(statusCalls);
      expect(onApplied).not.toHaveBeenCalled();
      expect(saveUserConfig).not.toHaveBeenCalled();
    });

    it('retry without a session does nothing', async () => {
      app.start();
      await settle();

      app.retry();
      await settle();

      expect(fetchUserConfig).not.toHaveBeenCalled();
    });
  });

  describe('след сверки', () => {
    let anchor: SyncAnchorStorage;

    function readAnchor() {
      return parseSyncAnchor(anchor.load());
    }

    beforeEach(() => {
      anchor = createSyncAnchorStorage('cloud-sync-anchor', () => mem);
      app = createCloudSyncApp(makeDeps({ anchor }));
    });

    it('после загрузки из облака след хранит версию облака и облачные данные', async () => {
      seed(LOCAL_DATA);
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(CLOUD_DATA), 'v1'));
      view.askConflict.mockResolvedValue('cloud');

      await startSignedIn();

      const parsed = readAnchor();
      expect(parsed).not.toBeNull();
      if (parsed) {
        expect(parsed.userId).toBe('user-alice');
        expect(parsed.cloudUpdatedAt).toBe('v1');
        expect(Object.fromEntries(parsed.values)).toEqual(CLOUD_DATA);
      }
    });

    it('облако не менялось, данные браузера изменились → сохранение в облако без вопроса', async () => {
      seed(CLOUD_DATA);
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(CLOUD_DATA), 'v1'));

      await startSignedIn();

      expect(view.askConflict).not.toHaveBeenCalled();
      app.stop();
      userWrites('todo-list', TODOS);

      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(CLOUD_DATA), 'v1'));
      app = createCloudSyncApp(makeDeps({ anchor }));
      auth.session = ALICE;
      app.start();
      await settle();

      expect(view.askConflict).not.toHaveBeenCalled();
      expect(saveUserConfig).toHaveBeenCalledTimes(1);
      expect(lastSaved()?.data['todo-list']).toEqual(JSON.parse(TODOS));
      expect(onApplied).not.toHaveBeenCalled();
      statusIs('synced');
    });

    it('данные браузера не менялись, облако изменилось → загрузка из облака без вопроса', async () => {
      seed(LOCAL_DATA);
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(LOCAL_DATA), 'v1'));

      await startSignedIn();

      app.stop();
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(CLOUD_DATA), 'v2'));

      app = createCloudSyncApp(makeDeps({ anchor }));
      auth.session = ALICE;
      app.start();
      await settle();

      expect(view.askConflict).not.toHaveBeenCalled();
      expect(saveUserConfig).not.toHaveBeenCalled();
      expect(mem.getItem('todo-list')).toBe(OTHER_TODOS);
      expect(onApplied).toHaveBeenCalledTimes(1);
      const parsed = readAnchor();
      expect(parsed).not.toBeNull();
      if (parsed) {
        expect(parsed.cloudUpdatedAt).toBe('v2');
        expect(Object.fromEntries(parsed.values)).toEqual(CLOUD_DATA);
      }
    });

    it('изменились обе стороны → вопрос пользователю', async () => {
      seed(LOCAL_DATA);
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(LOCAL_DATA), 'v1'));

      await startSignedIn();

      expect(saveUserConfig).not.toHaveBeenCalled();

      app.stop();
      // Изменяем оба ключа на значения, отличные и от облака, и от следа.
      userWrites('day-schedule', '[{"icon":"🌙","title":"спать","time":"23:00"}]');
      userWrites('todo-list', '[{"check":false,"title":"Унести мусор","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""}]');
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(CLOUD_DATA), 'v2'));

      app = createCloudSyncApp(makeDeps({ anchor }));
      auth.session = ALICE;
      app.start();
      await settle();

      expect(view.askConflict).toHaveBeenCalledTimes(1);
    });

    it('след другого пользователя не подходит', async () => {
      anchor.save(serializeSyncAnchor({ userId: 'user-bob', cloudUpdatedAt: 'v1', values: new Map(Object.entries(LOCAL_DATA)) }));
      seed(LOCAL_DATA);
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(CLOUD_DATA), 'v1'));

      await startSignedIn(ALICE);

      expect(view.askConflict).toHaveBeenCalledTimes(1);
    });

    it('нечитаемый след не мешает — расхождение спрашивает', async () => {
      anchor.save('мусор');
      seed(LOCAL_DATA);
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(CLOUD_DATA), 'v1'));

      await startSignedIn();

      expect(view.askConflict).toHaveBeenCalledTimes(1);
    });

    it('без хранилища следа расхождение спрашивает', async () => {
      app = createCloudSyncApp(makeDeps());
      seed(CLOUD_DATA);
      userWrites('todo-list', TODOS);
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(CLOUD_DATA), 'v1'));

      await startSignedIn();

      expect(view.askConflict).toHaveBeenCalledTimes(1);
    });

    it('после сохранения в облако след хранит версию из ответа сервера', async () => {
      seed(LOCAL_DATA);
      fetchUserConfig.mockResolvedValue(fetchOk(null, null));

      await startSignedIn();

      expect(saveUserConfig).toHaveBeenCalledTimes(1);
      const parsed = readAnchor();
      expect(parsed).not.toBeNull();
      if (parsed) {
        expect(parsed.userId).toBe('user-alice');
        expect(parsed.cloudUpdatedAt).toBe(SAVE_UPDATED_AT);
        expect(Object.fromEntries(parsed.values)).toEqual(LOCAL_DATA);
      }
    });

    it('отложенное сохранение обновляет след', async () => {
      seed(LOCAL_DATA);
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(LOCAL_DATA), 'v1'));

      await startSignedIn();

      userWrites('shopping-list', '[{"name":"ogurcy","count":1,"unit":"","check":false}]');
      ticker.fire();
      await settle();

      const parsed = readAnchor();
      expect(parsed).not.toBeNull();
      if (parsed) {
        expect(parsed.cloudUpdatedAt).toBe(SAVE_UPDATED_AT);
        expect(parsed.values.get('shopping-list')).toBe('[{"name":"ogurcy","count":1,"unit":"","check":false}]');
      }
    });

    it('неудачное сохранение след не трогает', async () => {
      seed(LOCAL_DATA);
      fetchUserConfig.mockResolvedValue(fetchOk(cloudRecord(LOCAL_DATA), 'v1'));

      await startSignedIn();

      saveUserConfig.mockResolvedValueOnce(saveFails(true));
      userWrites('todo-list', TODOS);
      ticker.fire();
      await settle();

      const parsed = readAnchor();
      expect(parsed).not.toBeNull();
      if (parsed) {
        expect(parsed.cloudUpdatedAt).toBe('v1');
      }
    });
  });
});
