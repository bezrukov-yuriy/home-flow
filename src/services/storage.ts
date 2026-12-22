/** Хранилище расписания: JSON-текст массива записей {icon, title, time} под одним ключом. */
export interface ScheduleStorage {
  /**
   * Сохранённый JSON-текст, исходный текст в старом формате
   * или null, если ничего не сохранено или хранилище недоступно.
   */
  load(): string | null;
  /** Возвращает false, если сохранить не удалось. */
  save(text: string): boolean;
}

/** Хранилище списка задач: JSON-текст массива задач под одним ключом. */
export interface TodoStorage {
  /** Сохранённый текст или null, если ничего не сохранено или хранилище недоступно. */
  load(): string | null;
  /** Возвращает false, если сохранить не удалось. */
  save(text: string): boolean;
}

/**
 * Общая реализация: доступ к localStorage обёрнут в try/catch,
 * чтобы запрет хранилища не ломал приложение.
 */
function createTextStorage(key: string, getStorage: () => Storage) {
  return {
    load() {
      try {
        return getStorage().getItem(key);
      }
      catch {
        return null;
      }
    },
    save(text: string) {
      try {
        getStorage().setItem(key, text);
        return true;
      }
      catch {
        return false;
      }
    },
  };
}

/** Создаёт хранилище расписания с заданным ключом. */
export function createScheduleStorage(
  key: string,
  getStorage: () => Storage = () => window.localStorage,
): ScheduleStorage {
  return createTextStorage(key, getStorage);
}

/** Создаёт хранилище списка задач с заданным ключом. */
export function createTodoStorage(
  key: string,
  getStorage: () => Storage = () => window.localStorage,
): TodoStorage {
  return createTextStorage(key, getStorage);
}

/** Хранилище списка покупок: JSON-текст массива продуктов под одним ключом. */
export interface ShoppingStorage {
  /** Сохранённый текст или null, если ничего не сохранено или хранилище недоступно. */
  load(): string | null;
  /** Возвращает false, если сохранить не удалось. */
  save(text: string): boolean;
}

/** Создаёт хранилище списка покупок с заданным ключом. */
export function createShoppingStorage(
  key: string,
  getStorage: () => Storage = () => window.localStorage,
): ShoppingStorage {
  return createTextStorage(key, getStorage);
}

/** Хранилище активной вкладки: id вкладки текстом под одним ключом. */
export interface TabStorage {
  /** Сохранённый текст или null, если ничего не сохранено или хранилище недоступно. */
  load(): string | null;
  /** Возвращает false, если сохранить не удалось. */
  save(text: string): boolean;
}

/** Создаёт хранилище активной вкладки с заданным ключом. */
export function createTabStorage(
  key: string,
  getStorage: () => Storage = () => window.localStorage,
): TabStorage {
  return createTextStorage(key, getStorage);
}

/** Хранилище текстовых значений по нескольким ключам — для экспорта и импорта конфигурации. */
export interface KeyValueStorage {
  /**
   * Значения по ключам: текст или null, если по ключу ничего не сохранено.
   * null — если хранилище недоступно.
   */
  readAll(keys: readonly string[]): ReadonlyMap<string, string | null> | null;
  /** Записывает текст по каждому ключу. Возвращает false, если записать не удалось. */
  writeAll(values: ReadonlyMap<string, string>): boolean;
}

/** Создаёт хранилище значений по нескольким ключам. */
export function createKeyValueStorage(getStorage: () => Storage = () => window.localStorage): KeyValueStorage {
  return {
    readAll(keys) {
      try {
        const storage = getStorage();
        return new Map(keys.map((key) => [key, storage.getItem(key)] as const));
      }
      catch {
        return null;
      }
    },
    writeAll(values) {
      try {
        const storage = getStorage();
        for (const [key, text] of values) {
          storage.setItem(key, text);
        }
        return true;
      }
      catch {
        return false;
      }
    },
  };
}
