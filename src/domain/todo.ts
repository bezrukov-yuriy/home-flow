/**
 * Список задач: чистая логика без DOM, хранилища и таймеров.
 * Текущее время всегда передаётся параметром now.
 */

import { formatAgo, msUntilAgoChanges } from './format';

/** Одна задача. Формат совпадает с элементами массива в хранилище (ключ `todo-list`). */
export interface TodoItem {
  /** Выполнена ли задача. */
  readonly check: boolean;
  /** Текст задачи. */
  readonly title: string;
  /** Дата создания — строка ISO. */
  readonly dateStart: string;
  /** Дата выполнения — строка ISO; пустая строка, пока задача не выполнена. */
  readonly dateEnd: string;
}

/** Сколько дней после выполнения задача остаётся в списке. */
export const TODO_KEEP_DAYS = 7;

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const TODO_KEEP_MS = TODO_KEEP_DAYS * MS_PER_DAY;

/** Момент времени из ISO-строки; для некорректной строки — 0, чтобы сортировка не ломалась. */
function timestamp(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

/** Выполнена ли задача настолько давно, что её пора удалить. */
function isExpired(item: TodoItem, now: Date): boolean {
  if (!item.check || item.dateEnd === '') {
    return false;
  }
  const ageMs = now.getTime() - Date.parse(item.dateEnd);
  return !Number.isNaN(ageMs) && ageMs > TODO_KEEP_MS;
}

function isTodoItem(value: unknown): value is TodoItem {
  return (
    typeof value === 'object' &&
    value !== null &&
    'check' in value &&
    typeof value.check === 'boolean' &&
    'title' in value &&
    typeof value.title === 'string' &&
    value.title.trim() !== '' &&
    'dateStart' in value &&
    typeof value.dateStart === 'string' &&
    'dateEnd' in value &&
    typeof value.dateEnd === 'string'
  );
}

/**
 * Упорядочивает задачи: невыполненные сохраняют порядок массива (его задаёт перетаскивание;
 * новая задача встаёт первой — addTodo уже ставит её в начало), выполненные — в конце списка,
 * от старых к новым по dateEnd (при равных датах — порядок массива).
 * Исходный массив не меняется.
 */
export function sortTodos(items: readonly TodoItem[]): readonly TodoItem[] {
  return [...items].sort((a, b) => {
    if (a.check !== b.check) {
      return a.check ? 1 : -1;
    }
    if (a.check) {
      return timestamp(a.dateEnd) - timestamp(b.dateEnd);
    }
    // Невыполненные — стабильная сортировка: порядок массива сохраняется.
    return 0;
  });
}

/**
 * Переставляет невыполненную задачу `target` перед задачей `before` (тоже невыполненной);
 * `before === null` — в конец невыполненных, перед первой выполненной. Порядок задаёт перетаскивание.
 * Возвращает тот же массив, если ничего не меняется: задача выполнена, её нет в списке, `before` не найден или место то же.
 */
export function moveTodo(items: readonly TodoItem[], target: TodoItem, before: TodoItem | null): readonly TodoItem[] {
  if (!items.includes(target) || target.check) {
    return items;
  }
  const rest = items.filter((i) => i !== target);
  let insertIndex: number;
  if (before === null) {
    // В конец невыполненных — индекс первой выполненной в rest, или rest.length.
    insertIndex = rest.findIndex((i) => i.check);
    if (insertIndex === -1) {
      insertIndex = rest.length;
    }
  }
  else {
    const idx = rest.indexOf(before);
    if (idx === -1) {
      return items;
    }
    insertIndex = idx;
  }
  // Собираем результат и сравниваем поэлементно с исходным массивом.
  const result = [...rest.slice(0, insertIndex), target, ...rest.slice(insertIndex)];
  for (let i = 0; i < items.length; i++) {
    if (result[i] !== items[i]) {
      return result;
    }
  }
  return items;
}

/** Добавляет задачу в начало списка. Пустой заголовок не добавляется — возвращается тот же массив. */
export function addTodo(
  items: readonly TodoItem[],
  title: string,
  now: Date,
): readonly TodoItem[] {
  const trimmed = title.trim();
  if (trimmed === '') {
    return items;
  }
  const item: TodoItem = {
    check: false,
    title: trimmed,
    dateStart: now.toISOString(),
    dateEnd: '',
  };
  return sortTodos([item, ...items]);
}

/** До скольких дней возраст задачи показывается в днях («12 дней назад»); старше — датой создания. */
export const TODO_AGE_DAYS = 30;

/** Момент создания задачи; null — дата записи отсутствует или некорректна. */
function createdAt(item: TodoItem): Date | null {
  const ms = Date.parse(item.dateStart);
  return Number.isNaN(ms) ? null : new Date(ms);
}

/**
 * Подпись возраста задачи — сколько прошло с её создания: «только что», «5 минут назад»,
 * «2 часа назад», «3 дня назад» — до TODO_AGE_DAYS дней; старше — момент создания
 * («29 декабря, 14:05»). Выполненной задачи подпись не показывается, как и при некорректной
 * или отсутствующей дате создания — null.
 */
export function createdAgoText(item: TodoItem, now: Date): string | null {
  if (item.check) {
    return null;
  }
  const at = createdAt(item);
  return at === null ? null : formatAgo(now, at, TODO_AGE_DAYS);
}

/**
 * Сколько миллисекунд осталось до смены подписи возраста задачи (createdAgoText);
 * null — подпись не показывается (задача выполнена, нет корректной даты создания), ждать нечего.
 */
export function msUntilCreatedAgoChanges(item: TodoItem, now: Date): number | null {
  if (item.check) {
    return null;
  }
  const at = createdAt(item);
  return at === null ? null : msUntilAgoChanges(now, at, TODO_AGE_DAYS);
}

/** Уровень подсветки: «warn» — жёлтый, «alert» — красный, «normal» — обычный цвет. */
export type AttentionLevel = 'normal' | 'warn' | 'alert';

/** Счётчик невыполненных задач на вкладке становится жёлтым, когда их больше этого числа. */
export const TODO_BADGE_WARN_COUNT = 5;

/** Счётчик невыполненных задач на вкладке становится красным, когда их больше этого числа. */
export const TODO_BADGE_ALERT_COUNT = 10;

/** Подпись возраста задачи становится жёлтой, когда с её создания прошло больше этого числа суток. */
export const TODO_AGE_WARN_DAYS = 1;

/** Подпись возраста задачи становится красной, когда с её создания прошло больше этого числа суток. */
export const TODO_AGE_ALERT_DAYS = 2;

/** Число невыполненных задач — то, что показывает счётчик на вкладке. */
export function openTodoCount(items: readonly TodoItem[]): number {
  let count = 0;
  for (const item of items) {
    if (!item.check) {
      count += 1;
    }
  }
  return count;
}

/**
 * Уровень подсветки по порогам: «warn», когда значение больше `warnAbove`,
 * «alert» — когда больше `alertAbove`, иначе «normal».
 */
export function attentionLevel(value: number, warnAbove: number, alertAbove: number): AttentionLevel {
  if (value > alertAbove) {
    return 'alert';
  }
  if (value > warnAbove) {
    return 'warn';
  }
  return 'normal';
}

/** Уровень подсветки счётчика на вкладке по числу невыполненных задач: жёлтый — больше 5, красный — больше 10. */
export function openCountLevel(count: number): AttentionLevel {
  return attentionLevel(count, TODO_BADGE_WARN_COUNT, TODO_BADGE_ALERT_COUNT);
}

/**
 * Уровень подсветки подписи возраста задачи: жёлтая — задача старше TODO_AGE_WARN_DAYS суток,
 * красная — старше TODO_AGE_ALERT_DAYS суток. Выполненной задаче и задаче без корректной даты
 * создания подпись не показывается — «normal».
 */
export function createdAgeLevel(item: TodoItem, now: Date): AttentionLevel {
  if (item.check) {
    return 'normal';
  }
  const at = createdAt(item);
  if (at === null) {
    return 'normal';
  }
  return attentionLevel(
    now.getTime() - at.getTime(),
    TODO_AGE_WARN_DAYS * MS_PER_DAY,
    TODO_AGE_ALERT_DAYS * MS_PER_DAY,
  );
}

/** Результат переключения отметки выполнения. */
export interface ToggleTodoResult {
  readonly items: readonly TodoItem[];
  /** Обновлённая задача — новый объект, не тот, что был передан. */
  readonly item: TodoItem;
}

/**
 * Переключает отметку выполнения.
 * Выполненная задача получает dateEnd и уходит в конец списка;
 * снявшая отметку теряет dateEnd и возвращается к невыполненным.
 * Возвращает null, если задачи нет в списке. Исходный массив не меняется.
 */
export function toggleTodo(
  items: readonly TodoItem[],
  target: TodoItem,
  now: Date,
): ToggleTodoResult | null {
  if (!items.includes(target)) {
    return null;
  }
  const item: TodoItem = target.check
    ? { ...target, check: false, dateEnd: '' }
    : { ...target, check: true, dateEnd: now.toISOString() };
  const next = items.map((current) => (current === target ? item : current));
  return { items: sortTodos(next), item };
}

/**
 * Удаляет задачу из списка. Порядок остальных задач не меняется.
 * Возвращает тот же массив, если задачи в нём нет.
 */
export function removeTodo(items: readonly TodoItem[], target: TodoItem): readonly TodoItem[] {
  return items.includes(target) ? items.filter((item) => item !== target) : items;
}

/**
 * Переименовывает задачу: название обрезается по краям, порядок списка не меняется.
 * Пустое название игнорируется — возвращается тот же массив (и если задачи в нём нет).
 */
export function renameTodo(items: readonly TodoItem[], target: TodoItem, title: string): readonly TodoItem[] {
  const trimmed = title.trim();
  if (trimmed === '' || !items.includes(target)) {
    return items;
  }
  return items.map((item) => (item === target ? { ...item, title: trimmed } : item));
}

/** Удаляет выполненные задачи, которые выполнены более чем TODO_KEEP_DAYS назад. */
export function pruneTodos(items: readonly TodoItem[], now: Date): readonly TodoItem[] {
  return items.filter((item) => !isExpired(item, now));
}

/** Один и тот же календарный день по местному времени; некорректная дата не совпадает ни с какой. */
function isSameLocalDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Отметка ежедневной задачи, поставленная не сегодня: её пора сбросить. */
function isStaleCheck(item: TodoItem, now: Date): boolean {
  return item.check && !isSameLocalDay(new Date(item.dateEnd), now);
}

/**
 * Сбрасывает отметку выполнения ежедневных задач, поставленную в другой день:
 * check становится false, dateEnd очищается — задача снова ждёт выполнения.
 * Отметка, поставленная сегодня, остаётся. Отметка без даты выполнения сбрасывается:
 * неизвестно, когда она была поставлена.
 *
 * Возвращает тот же массив, если сбрасывать нечего; иначе — новый, в порядке показа.
 */
export function resetDailyTodos(items: readonly TodoItem[], now: Date): readonly TodoItem[] {
  if (!items.some((item) => isStaleCheck(item, now))) {
    return items;
  }
  return sortTodos(items.map((item) => (isStaleCheck(item, now) ? { ...item, check: false, dateEnd: '' } : item)));
}

/** Читает список из JSON-текста хранилища. null — если это не массив; некорректные элементы пропускаются. */
export function parseTodos(text: string): readonly TodoItem[] | null {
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
  const items: TodoItem[] = [];
  for (const entry of entries) {
    if (isTodoItem(entry)) {
      items.push({
        check: entry.check,
        title: entry.title,
        dateStart: entry.dateStart,
        dateEnd: entry.dateEnd,
      });
    }
  }
  return items;
}

/** Записывает список в JSON-текст для хранилища: только четыре свойства задачи. */
export function serializeTodos(items: readonly TodoItem[]): string {
  return JSON.stringify(
    items.map((item) => ({
      check: item.check,
      title: item.title,
      dateStart: item.dateStart,
      dateEnd: item.dateEnd,
    })),
  );
}
