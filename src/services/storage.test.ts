import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HiddenTabsStorage, HistoryStorage, KeyValueStorage, ScheduleStorage, ShoppingStorage, SyncAnchorStorage, TabStorage, TodoStorage } from './storage';
import {
  createHiddenTabsStorage,
  createHistoryStorage,
  createKeyValueStorage,
  createScheduleStorage,
  createShoppingStorage,
  createStorageChanges,
  createSyncAnchorStorage,
  createTabStorage,
  createTodoStorage,
  createTrackedStorage,
} from './storage';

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
      const entries = Array.from(data.keys());
      return entries[index] ?? null;
    },
    clear() {
      data.clear();
    },
  };
}

describe('createScheduleStorage', () => {
  let storage: ScheduleStorage;

  beforeEach(() => {
    const mem = createMemoryStorage();
    storage = createScheduleStorage('test-key', () => mem);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('saves then loads the same text', () => {
    expect(storage.save('hello')).toBe(true);
    expect(storage.load()).toBe('hello');
  });

  it('a fresh storage yields null from load', () => {
    expect(storage.load()).toBeNull();
  });

  it('uses the given key', () => {
    storage.save('value');
    const mem = createMemoryStorage();
    const other = createScheduleStorage('other-key', () => mem);
    expect(other.load()).toBeNull();
  });

  it('getStorage that throws → load returns null and save returns false', () => {
    const broken = createScheduleStorage('key', () => {
      throw new Error('blocked');
    });
    expect(broken.load()).toBeNull();
    expect(broken.save('text')).toBe(false);
  });

  it('setItem that throws → save returns false', () => {
    const mem = createMemoryStorage();
    const bad = createScheduleStorage('key', () => {
      const original = mem.setItem.bind(mem);
      return {
        ...mem,
        setItem() {
          original('x', 'y');
          throw new Error('quota');
        },
      };
    });
    expect(bad.save('text')).toBe(false);
  });
});

describe('createTodoStorage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('saves then loads the same JSON text under the given key', () => {
    const mem = createMemoryStorage();
    const storage: TodoStorage = createTodoStorage('todo-list', () => mem);
    const text = JSON.stringify([{ check: false, title: 'Задача', dateStart: '2026-12-10T06:00:00.000Z', dateEnd: '' }]);

    expect(storage.save(text)).toBe(true);
    expect(storage.load()).toBe(text);
    expect(mem.getItem('todo-list')).toBe(text);
    expect(createScheduleStorage('day-schedule', () => mem).load()).toBeNull();
  });

  it('a fresh storage yields null from load', () => {
    expect(createTodoStorage('todo-list', () => createMemoryStorage()).load()).toBeNull();
  });

  it('getStorage that throws → load returns null and save returns false', () => {
    const broken = createTodoStorage('todo-list', () => {
      throw new Error('blocked');
    });
    expect(broken.load()).toBeNull();
    expect(broken.save('[]')).toBe(false);
  });
});

describe('createShoppingStorage', () => {
  it('saves then loads the same JSON text under the given key', () => {
    const mem = createMemoryStorage();
    const storage: ShoppingStorage = createShoppingStorage('shopping-list', () => mem);
    const text = JSON.stringify([{ name: 'огурцы', count: 1, unit: 'кг', check: false }]);

    expect(storage.save(text)).toBe(true);
    expect(storage.load()).toBe(text);
    expect(mem.getItem('shopping-list')).toBe(text);
    expect(createTodoStorage('todo-list', () => mem).load()).toBeNull();
  });

  it('a fresh storage yields null from load; a blocked storage yields null and false', () => {
    expect(createShoppingStorage('shopping-list', () => createMemoryStorage()).load()).toBeNull();

    const broken = createShoppingStorage('shopping-list', () => {
      throw new Error('blocked');
    });
    expect(broken.load()).toBeNull();
    expect(broken.save('[]')).toBe(false);
  });
});

describe('createTabStorage', () => {
  it('saves then loads the tab id under the given key', () => {
    const mem = createMemoryStorage();
    const storage: TabStorage = createTabStorage('active-tab', () => mem);

    expect(storage.save('todo')).toBe(true);
    expect(storage.load()).toBe('todo');
    expect(mem.getItem('active-tab')).toBe('todo');
    expect(createTodoStorage('todo-list', () => mem).load()).toBeNull();
  });

  it('a fresh storage yields null; a blocked storage yields null and false', () => {
    expect(createTabStorage('active-tab', () => createMemoryStorage()).load()).toBeNull();

    const broken = createTabStorage('active-tab', () => {
      throw new Error('blocked');
    });
    expect(broken.load()).toBeNull();
    expect(broken.save('todo')).toBe(false);
  });
});

describe('createHiddenTabsStorage', () => {
  it('saves then loads the list of hidden tabs under the given key', () => {
    const mem = createMemoryStorage();
    const storage: HiddenTabsStorage = createHiddenTabsStorage('hidden-tabs', () => mem);

    expect(storage.save('["daily","shopping"]')).toBe(true);
    expect(storage.load()).toBe('["daily","shopping"]');
    expect(mem.getItem('hidden-tabs')).toBe('["daily","shopping"]');
    expect(createTabStorage('active-tab', () => mem).load()).toBeNull();
  });

  it('a fresh storage yields null; a blocked storage yields null and false', () => {
    expect(createHiddenTabsStorage('hidden-tabs', () => createMemoryStorage()).load()).toBeNull();

    const broken = createHiddenTabsStorage('hidden-tabs', () => {
      throw new Error('blocked');
    });
    expect(broken.load()).toBeNull();
    expect(broken.save('[]')).toBe(false);
  });
});

describe('createHistoryStorage', () => {
  it('saves then loads the same JSON text under the given key', () => {
    const mem = createMemoryStorage();
    const storage: HistoryStorage = createHistoryStorage('data-history', () => mem);
    const text = JSON.stringify({ updatedAt: 123, snapshots: [] });

    expect(storage.save(text)).toBe(true);
    expect(storage.load()).toBe(text);
    expect(mem.getItem('data-history')).toBe(text);
  });

  it('a fresh storage yields null from load', () => {
    expect(createHistoryStorage('data-history', () => createMemoryStorage()).load()).toBeNull();
  });

  it('getStorage that throws → load returns null and save returns false', () => {
    const broken = createHistoryStorage('data-history', () => {
      throw new Error('blocked');
    });
    expect(broken.load()).toBeNull();
    expect(broken.save('{}')).toBe(false);
  });
});

describe('createSyncAnchorStorage', () => {
  it('saves then loads the same JSON text under the given key', () => {
    const mem = createMemoryStorage();
    const storage: SyncAnchorStorage = createSyncAnchorStorage('cloud-sync-anchor', () => mem);
    const text = JSON.stringify({ userId: 'user-alice', cloudUpdatedAt: 'v1', values: { 'todo-list': '[]' } });

    expect(storage.save(text)).toBe(true);
    expect(storage.load()).toBe(text);
    expect(mem.getItem('cloud-sync-anchor')).toBe(text);
    expect(createTodoStorage('todo-list', () => mem).load()).toBeNull();
  });

  it('a fresh storage yields null from load', () => {
    expect(createSyncAnchorStorage('cloud-sync-anchor', () => createMemoryStorage()).load()).toBeNull();
  });

  it('getStorage that throws → load returns null and save returns false', () => {
    const broken = createSyncAnchorStorage('cloud-sync-anchor', () => {
      throw new Error('blocked');
    });
    expect(broken.load()).toBeNull();
    expect(broken.save('{}')).toBe(false);
  });
});

describe('createKeyValueStorage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('readAll returns the stored text by key and null for a key without a value', () => {
    const mem = createMemoryStorage();
    mem.setItem('day-schedule', '[]');
    const storage: KeyValueStorage = createKeyValueStorage(() => mem);

    expect(storage.readAll(['day-schedule', 'todo-list'])).toEqual(
      new Map([
        ['day-schedule', '[]'],
        ['todo-list', null],
      ]),
    );
    expect(storage.readAll([])).toEqual(new Map());
  });

  it('writeAll writes the text under every key, an empty string included', () => {
    const mem = createMemoryStorage();
    const storage = createKeyValueStorage(() => mem);

    expect(storage.writeAll(new Map([['day-schedule', '[]'], ['todo-list', '']]))).toBe(true);
    expect(mem.getItem('day-schedule')).toBe('[]');
    expect(mem.getItem('todo-list')).toBe('');
  });

  it('a value written by writeAll is read back by the per-key storages', () => {
    const mem = createMemoryStorage();
    createKeyValueStorage(() => mem).writeAll(new Map([['todo-list', '[{"check":false}]']]));

    expect(createTodoStorage('todo-list', () => mem).load()).toBe('[{"check":false}]');
  });

  it('unavailable storage: readAll returns null and writeAll returns false', () => {
    const broken = createKeyValueStorage(() => {
      throw new Error('blocked');
    });

    expect(broken.readAll(['day-schedule'])).toBeNull();
    expect(broken.writeAll(new Map([['day-schedule', '[]']]))).toBe(false);
  });

  it('setItem that throws → writeAll returns false', () => {
    const mem = createMemoryStorage();
    const original = mem.setItem.bind(mem);
    const bad = createKeyValueStorage(() => ({
      ...mem,
      setItem(key: string, value: string) {
        original(key, value);
        throw new Error('quota');
      },
    }));

    expect(bad.writeAll(new Map([['day-schedule', '[]']]))).toBe(false);
    expect(mem.getItem('day-schedule')).toBe('[]');
  });
});

describe('createStorageChanges', () => {
  it('notify calls every subscriber with the key; an unsubscribed listener is not called', () => {
    const changes = createStorageChanges();
    const first = vi.fn<(key: string) => void>();
    const second = vi.fn<(key: string) => void>();
    const stopFirst = changes.subscribe(first);
    changes.subscribe(second);

    changes.notify('todo-list');
    stopFirst();
    changes.notify('day-schedule');

    expect(first.mock.calls).toEqual([['todo-list']]);
    expect(second.mock.calls).toEqual([['todo-list'], ['day-schedule']]);
  });

  it('unsubscribe is safe to call twice and with no subscribers notify does nothing', () => {
    const changes = createStorageChanges();
    const listener = vi.fn<(key: string) => void>();
    const stop = changes.subscribe(listener);

    stop();
    stop();
    expect(() => changes.notify('x')).not.toThrow();
    expect(listener).not.toHaveBeenCalled();
  });

  it('a listener that throws does not stop the other listeners', () => {
    const changes = createStorageChanges();
    const after = vi.fn<(key: string) => void>();
    changes.subscribe(() => {
      throw new Error('broken listener');
    });
    changes.subscribe(after);

    expect(() => changes.notify('todo-list')).not.toThrow();
    expect(after).toHaveBeenCalledWith('todo-list');
  });
});

describe('createTrackedStorage', () => {
  it('setItem writes through and reports the key; reads and length come from the inner storage', () => {
    const mem = createMemoryStorage();
    const changes = createStorageChanges();
    const listener = vi.fn<(key: string) => void>();
    changes.subscribe(listener);
    const tracked = createTrackedStorage(mem, changes);

    tracked.setItem('todo-list', '[]');

    expect(mem.getItem('todo-list')).toBe('[]');
    expect(tracked.getItem('todo-list')).toBe('[]');
    expect(tracked.length).toBe(1);
    expect(tracked.key(0)).toBe('todo-list');
    expect(listener.mock.calls).toEqual([['todo-list']]);
  });

  it('reads, including a missing key, report nothing', () => {
    const changes = createStorageChanges();
    const listener = vi.fn<(key: string) => void>();
    changes.subscribe(listener);
    const tracked = createTrackedStorage(createMemoryStorage(), changes);

    tracked.getItem('nothing');
    tracked.key(0);

    expect(listener).not.toHaveBeenCalled();
  });

  it('a failed setItem does not report', () => {
    const mem = createMemoryStorage();
    const original = mem.setItem.bind(mem);
    const failing: Storage = {
      ...mem,
      setItem(key: string, value: string) {
        original(key, value);
        throw new Error('quota');
      },
    };
    const changes = createStorageChanges();
    const listener = vi.fn<(key: string) => void>();
    changes.subscribe(listener);

    expect(() => createTrackedStorage(failing, changes).setItem('x', 'y')).toThrow('quota');
    expect(listener).not.toHaveBeenCalled();
  });

  it('removeItem reports an existing key and stays silent for a missing one', () => {
    const mem = createMemoryStorage();
    mem.setItem('todo-list', '[]');
    const changes = createStorageChanges();
    const listener = vi.fn<(key: string) => void>();
    changes.subscribe(listener);
    const tracked = createTrackedStorage(mem, changes);

    tracked.removeItem('nothing');
    tracked.removeItem('todo-list');

    expect(mem.getItem('todo-list')).toBeNull();
    expect(listener.mock.calls).toEqual([['todo-list']]);
  });

  it('clear reports every removed key', () => {
    const mem = createMemoryStorage();
    mem.setItem('a', '1');
    mem.setItem('b', '2');
    const changes = createStorageChanges();
    const listener = vi.fn<(key: string) => void>();
    changes.subscribe(listener);

    createTrackedStorage(mem, changes).clear();

    expect(mem.length).toBe(0);
    expect(listener.mock.calls.map(([key]) => key).sort()).toEqual(['a', 'b']);
  });

  it('the per-key and multi-key storages over a tracked storage report every write', () => {
    const mem = createMemoryStorage();
    const changes = createStorageChanges();
    const listener = vi.fn<(key: string) => void>();
    changes.subscribe(listener);
    const getStorage = () => createTrackedStorage(mem, changes);

    createScheduleStorage('day-schedule', getStorage).save('[]');
    createKeyValueStorage(getStorage).writeAll(new Map([['todo-list', '[]'], ['daily-list', '']]));

    expect(listener.mock.calls).toEqual([['day-schedule'], ['todo-list'], ['daily-list']]);
  });
});
