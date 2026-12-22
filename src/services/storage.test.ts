import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KeyValueStorage, ScheduleStorage, ShoppingStorage, TabStorage, TodoStorage } from './storage';
import {
  createKeyValueStorage,
  createScheduleStorage,
  createShoppingStorage,
  createTabStorage,
  createTodoStorage,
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
