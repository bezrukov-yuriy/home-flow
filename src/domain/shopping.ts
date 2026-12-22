/**
 * Список покупок: чистая логика без DOM, хранилища и таймеров.
 * Одна строка текста — один продукт: «название - количество», где количество —
 * число и, через пробел, единицы: «огурцы - 1 кг», «молоко - 5л».
 */

export const SHOPPING_FORMAT_MESSAGE = 'ожидается «название - количество», например: огурцы - 1 кг';
export const SHOPPING_NAME_MESSAGE = 'не хватает названия';

/** Один продукт. Формат совпадает с элементами массива в хранилище (ключ `shopping-list`). */
export interface ShoppingItem {
  /** Название продукта. */
  readonly name: string;
  /** Сколько купить. */
  readonly count: number;
  /** Единицы измерения («кг», «шт», «упаковка»); пустая строка, если их нет. */
  readonly unit: string;
  /** Отмечен ли продукт — куплен. */
  readonly check: boolean;
}

/** Продукт, найденный в строке текста списка. */
export interface ShoppingEntry extends ShoppingItem {
  /** Устойчивый идентификатор — номер строки, в которой найден продукт. */
  readonly id: string;
  /** Номер строки в исходном тексте, начиная с 1. */
  readonly line: number;
}

/** Строка текста, которая не превратилась в продукт. */
export interface ShoppingIssue {
  /** Номер строки в исходном тексте, начиная с 1. */
  readonly line: number;
  /** Текст строки без изменений. */
  readonly text: string;
  /** Готовое сообщение для показа пользователю. */
  readonly message: string;
}

/** Результат разбора текста списка покупок. */
export interface ShoppingParseResult {
  /** Продукты в порядке строк исходного текста. */
  readonly entries: readonly ShoppingEntry[];
  /** Проблемные строки в порядке их следования в тексте. */
  readonly issues: readonly ShoppingIssue[];
}

/** Результат изменения одного продукта. */
export interface ShoppingUpdate<T extends ShoppingItem = ShoppingItem> {
  readonly items: readonly T[];
  /** Обновлённый продукт — новый объект, не тот, что был передан. */
  readonly item: T;
}

/**
 * «название - количество»: название — всё до последнего дефиса, за которым стоит число;
 * число — целое или дробное (разделитель точка или запятая); единицы — остаток строки,
 * вплотную к числу или через пробел. Название не может быть пустым или заканчиваться дефисом.
 */
const LINE_PATTERN = /^(.*)\s*-\s*(\d+(?:[.,]\d+)?)(?:\s*([^\s].*))?$/u;

/** Разбирает текст списка покупок: по строке на продукт; пустые строки пропускаются. */
export function parseShopping(text: string): ShoppingParseResult {
  const lines = text.split(/\r\n|\n|\r/);
  const entries: ShoppingEntry[] = [];
  const issues: ShoppingIssue[] = [];

  for (let i = 0; i < lines.length; i++) {
    const originalLine = lines[i];
    if (originalLine === undefined) {
      continue;
    }
    const lineNumber = i + 1;
    const trimmed = originalLine.trim();

    if (trimmed === '') {
      continue;
    }

    const match = trimmed.match(LINE_PATTERN);
    if (match === null) {
      issues.push({ line: lineNumber, text: originalLine, message: SHOPPING_FORMAT_MESSAGE });
      continue;
    }

    const name = (match[1] ?? '').trim();
    const countText = match[2];
    const unit = (match[3] ?? '').trim();
    if (countText === undefined) {
      issues.push({ line: lineNumber, text: originalLine, message: SHOPPING_FORMAT_MESSAGE });
      continue;
    }
    if (name === '') {
      issues.push({ line: lineNumber, text: originalLine, message: SHOPPING_NAME_MESSAGE });
      continue;
    }
    // «огурцы - -1 кг»: дефис перед числом остался в названии — передано отрицательное количество.
    if (name.endsWith('-')) {
      issues.push({ line: lineNumber, text: originalLine, message: SHOPPING_FORMAT_MESSAGE });
      continue;
    }

    entries.push({
      id: `line-${lineNumber}`,
      line: lineNumber,
      name,
      count: Number(countText.replace(',', '.')),
      unit,
      check: false,
    });
  }

  return { entries, issues };
}

/** Форматирует количество для текста списка: без лишних нулей. */
export function formatCount(count: number): string {
  return String(count);
}

/** Записывает продукты в текст списка — по строке на продукт: «название - количество единицы». */
export function shoppingText(items: readonly ShoppingItem[]): string {
  return items
    .map((item) => `${item.name} - ${formatCount(item.count)}${item.unit === '' ? '' : ` ${item.unit}`}`)
    .join('\n');
}

/** Заменяет строку с номером line (с 1) в тексте; пустой текст и номера вне текста остаются без изменений. */
export function replaceShoppingLine(text: string, line: number, replacement: string): string {
  if (text === '') {
    return text;
  }
  const lines = text.split('\n');
  const current = line >= 1 ? lines[line - 1] : undefined;
  if (current === undefined) {
    return text;
  }
  lines[line - 1] = replacement;
  return lines.join('\n');
}

/**
 * Переносит отметки «куплено» со старого списка на заново разобранный: продукт считается тем же,
 * если совпало название. Переименованный или новый продукт не отмечен.
 * При повторяющихся названиях отметки раздаются по порядку строк.
 */
export function keepShoppingChecks(
  entries: readonly ShoppingEntry[],
  previous: readonly ShoppingItem[],
): readonly ShoppingEntry[] {
  const used = new Set<ShoppingItem>();
  return entries.map((entry) => {
    const same = previous.find((item) => item.name === entry.name && item.check && !used.has(item));
    if (same === undefined) {
      return entry;
    }
    used.add(same);
    return { ...entry, check: true };
  });
}

/**
 * Порядок показа: неотмеченные продукты — в порядке списка, отмеченные — после них,
 * тоже в порядке списка, поэтому только что отмеченный оказывается в самом низу.
 */
export function sortShopping<T extends ShoppingItem>(items: readonly T[]): readonly T[] {
  return items.filter((item) => !item.check).concat(items.filter((item) => item.check));
}

/** Сколько знаков в начале названия определяют подгруппу продуктов. */
export const SHOPPING_GROUP_LENGTH = 3;

/** Часть списка показа: один продукт или подгруппа продуктов с общим началом названия. */
export interface ShoppingGroup<T extends ShoppingItem = ShoppingItem> {
  /** Продукты части в порядке списка. */
  readonly items: readonly T[];
  /** Общее начало названий — заголовок подгруппы; пустая строка, если продукт один. */
  readonly title: string;
}

/** Начало названия, по которому продукты попадают в одну подгруппу: первые знаки названия без учёта регистра. */
export function namePrefix(name: string): string {
  return [...name.trim()].slice(0, SHOPPING_GROUP_LENGTH).join('').toLowerCase();
}

/** Общее начало названий подгруппы — знаки первого названия; пробелы по краям отбрасываются. */
function commonTitle(items: readonly ShoppingItem[]): string {
  const first = items[0];
  if (first === undefined) {
    return '';
  }
  let letters = [...first.name.trim()];
  for (const item of items) {
    const other = [...item.name.trim()];
    let length = 0;
    while (length < letters.length && letters[length]?.toLowerCase() === other[length]?.toLowerCase()) {
      length++;
    }
    letters = letters.slice(0, length);
  }
  return letters.join('').trim();
}

/**
 * Делит список показа на части: продукты с одинаковым началом названия (namePrefix) и одинаковой
 * отметкой «куплено» идут вместе — подгруппа стоит на месте первого из них, остальные части
 * сохраняют порядок. Один продукт — часть без заголовка. Отмеченные и неотмеченные продукты
 * в одну подгруппу не попадают: отмеченные идут после неотмеченных.
 * Возвращает те же объекты продуктов; исходный массив не меняется.
 */
export function groupShopping<T extends ShoppingItem>(items: readonly T[]): readonly ShoppingGroup<T>[] {
  const keyOf = (item: ShoppingItem): string => `${item.check ? '1' : '0'}|${namePrefix(item.name)}`;
  const members = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = members.get(key);
    if (group === undefined) {
      members.set(key, [item]);
    }
    else {
      group.push(item);
    }
  }

  const parts: ShoppingGroup<T>[] = [];
  const emitted = new Set<string>();
  for (const item of items) {
    const key = keyOf(item);
    if (emitted.has(key)) {
      continue;
    }
    emitted.add(key);
    const group = members.get(key) ?? [item];
    parts.push(group.length === 1 ? { title: '', items: group } : { title: commonTitle(group), items: group });
  }
  return parts;
}

/** Что можно изменить у продукта при работе со списком: количество, отметку «куплено» или и то и другое. */
export type ShoppingChanges = Readonly<Partial<Pick<ShoppingItem, 'count' | 'check'>>>;

/**
 * Заменяет продукт target его изменённой копией; остальные продукты — те же объекты в том же порядке.
 * Возвращает null, если продукта нет в списке. Исходный массив не меняется.
 */
export function updateShoppingItem<T extends ShoppingItem>(
  items: readonly T[],
  target: T,
  changes: ShoppingChanges,
): ShoppingUpdate<T> | null {
  if (!items.includes(target)) {
    return null;
  }
  const item: T = { ...target, ...changes };
  return { items: items.map((current) => (current === target ? item : current)), item };
}

function isShoppingItem(value: unknown): value is ShoppingItem {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'name' in value &&
    typeof value.name === 'string' &&
    value.name.trim() !== '' &&
    'count' in value &&
    typeof value.count === 'number' &&
    Number.isFinite(value.count) &&
    value.count >= 0
  );
}

/**
 * Читает список покупок из JSON-текста хранилища: массив объектов {name, count, unit, check}.
 * null — если это не массив. Элементы без названия или с числом вместо названия и т. п. пропускаются;
 * без unit единицы — пустая строка, без check продукт не отмечен; лишние поля отбрасываются.
 */
export function parseStoredShopping(text: string): readonly ShoppingItem[] | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  }
  catch {
    return null;
  }
  if (!Array.isArray(raw)) {
    return null;
  }
  const entries: readonly unknown[] = raw;
  const items: ShoppingItem[] = [];
  for (const entry of entries) {
    if (isShoppingItem(entry)) {
      items.push({
        name: entry.name,
        count: entry.count,
        unit: 'unit' in entry && typeof entry.unit === 'string' ? entry.unit : '',
        check: 'check' in entry && entry.check === true,
      });
    }
  }
  return items;
}

/** Записывает список покупок в JSON-текст для хранилища: только четыре свойства продукта. */
export function serializeShopping(items: readonly ShoppingItem[]): string {
  return JSON.stringify(
    items.map((item) => ({
      name: item.name,
      count: item.count,
      unit: item.unit,
      check: item.check,
    })),
  );
}
