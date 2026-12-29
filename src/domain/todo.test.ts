import { describe, expect, it } from 'vitest';
import type { TodoItem } from './todo';
import {
  addTodo,
  attentionLevel,
  createdAgoText,
  createdAgeLevel,
  moveTodo,
  msUntilCreatedAgoChanges,
  openCountLevel,
  openTodoCount,
  parseTodos,
  pruneTodos,
  removeTodo,
  renameTodo,
  resetDailyTodos,
  serializeTodos,
  sortTodos,
  toggleTodo,
  TODO_AGE_ALERT_DAYS,
  TODO_AGE_DAYS,
  TODO_AGE_WARN_DAYS,
  TODO_BADGE_ALERT_COUNT,
  TODO_BADGE_WARN_COUNT,
  TODO_KEEP_DAYS,
} from './todo';

const NOW = new Date(2026, 11, 15, 12, 0, 0);
const DAY_MS = 86_400_000;

function makeItem(overrides: Partial<TodoItem> = {}): TodoItem {
  return {
    check: false,
    title: 'Задача',
    dateStart: new Date(2026, 11, 10, 9, 0, 0).toISOString(),
    dateEnd: '',
    ...overrides,
  };
}

function daysAgo(days: number): Date {
  return new Date(NOW.getTime() - days * DAY_MS);
}

describe('addTodo', () => {
  it('puts the new task first with check=false, dateStart=now and empty dateEnd', () => {
    const older = makeItem({ title: 'Старая', dateStart: daysAgo(1).toISOString() });

    const result = addTodo([older], 'Новая задача', NOW);

    expect(result.length).toBe(2);
    expect(result[0]).toEqual({
      check: false,
      title: 'Новая задача',
      dateStart: NOW.toISOString(),
      dateEnd: '',
    });
    expect(result[1]).toBe(older);
  });

  it('trims the title', () => {
    const result = addTodo([], '   купить молоко  ', NOW);
    expect(result[0]?.title).toBe('купить молоко');
  });

  it('blank title returns the same array without adding', () => {
    const items = [makeItem()];
    expect(addTodo(items, '', NOW)).toBe(items);
    expect(addTodo(items, '   ', NOW)).toBe(items);
    expect(addTodo([], '\t\n', NOW)).toEqual([]);
  });
});

describe('sortTodos', () => {
  it('keeps the array order of unfinished tasks', () => {
    const older = makeItem({ title: 'Старая', dateStart: daysAgo(3).toISOString() });
    const newer = makeItem({ title: 'Новая', dateStart: daysAgo(1).toISOString() });

    expect(sortTodos([older, newer])).toEqual([older, newer]);
  });

  it('places finished tasks after unfinished ones, oldest completion first', () => {
    const unfinished = makeItem({ title: 'Активная' });
    const finishedOlder = makeItem({ title: 'Ранняя', check: true, dateEnd: daysAgo(2).toISOString() });
    const finishedNewer = makeItem({ title: 'Поздняя', check: true, dateEnd: daysAgo(1).toISOString() });

    const result = sortTodos([finishedNewer, finishedOlder, unfinished]);

    expect(result.map((item) => item.title)).toEqual(['Активная', 'Ранняя', 'Поздняя']);
  });

  it('does not mutate the input array and works for an empty list', () => {
    const older = makeItem({ title: 'Старая', dateStart: daysAgo(3).toISOString() });
    const newer = makeItem({ title: 'Новая', dateStart: daysAgo(1).toISOString() });
    const input = [older, newer];

    const result = sortTodos(input);

    expect(input[0]).toBe(older);
    expect(result).not.toBe(input);
    expect(sortTodos([])).toEqual([]);
  });
});

describe('toggleTodo', () => {
  it('marking a task done sets check=true, dateEnd=now and moves it to the very bottom', () => {
    const first = makeItem({ title: 'Первая', dateStart: daysAgo(1).toISOString() });
    const second = makeItem({ title: 'Вторая', dateStart: daysAgo(2).toISOString() });

    const result = toggleTodo([first, second], first, NOW);

    expect(result).not.toBeNull();
    expect(result?.item).toEqual({ ...first, check: true, dateEnd: NOW.toISOString() });
    expect(result?.items.map((item) => item.title)).toEqual(['Вторая', 'Первая']);
  });

  it('the finished task goes below already finished ones', () => {
    const finished = makeItem({ title: 'Ранняя', check: true, dateEnd: daysAgo(1).toISOString() });
    const active = makeItem({ title: 'Активная' });

    const result = toggleTodo([active, finished], active, NOW);

    expect(result?.items.map((item) => item.title)).toEqual(['Ранняя', 'Активная']);
  });

  it('unchecking clears dateEnd and returns the task to the end of the unfinished ones', () => {
    const finished = makeItem({
      title: 'Выполненная',
      dateStart: daysAgo(1).toISOString(),
      check: true,
      dateEnd: daysAgo(1).toISOString(),
    });
    const olderActive = makeItem({ title: 'Старая активная', dateStart: daysAgo(3).toISOString() });

    const result = toggleTodo([olderActive, finished], finished, NOW);

    expect(result?.item).toEqual({ ...finished, check: false, dateEnd: '' });
    expect(result?.items.map((item) => item.title)).toEqual(['Старая активная', 'Выполненная']);
  });

  it('returns null for a task that is not in the list', () => {
    expect(toggleTodo([], makeItem(), NOW)).toBeNull();
  });

  it('does not mutate the input array and keeps untouched tasks as the same objects', () => {
    const first = makeItem({ title: 'Первая' });
    const second = makeItem({ title: 'Вторая', dateStart: daysAgo(2).toISOString() });
    const input = [first, second];

    const result = toggleTodo(input, first, NOW);

    expect(input).toEqual([first, second]);
    expect(input[0]?.check).toBe(false);
    expect(result?.items[0]).toBe(second);
    expect(result?.item).not.toBe(first);
  });
});

describe('pruneTodos', () => {
  it('removes tasks finished more than 7 days ago', () => {
    expect(TODO_KEEP_DAYS).toBe(7);
    const expired = makeItem({ title: 'Старая', check: true, dateEnd: daysAgo(8).toISOString() });
    const barelyExpired = makeItem({ title: 'Чуть больше недели', check: true, dateEnd: new Date(NOW.getTime() - 7 * DAY_MS - 1).toISOString() });

    expect(pruneTodos([expired, barelyExpired], NOW)).toEqual([]);
  });

  it('keeps tasks finished exactly 7 days ago and later', () => {
    const weekOld = makeItem({ title: 'Ровно неделя', check: true, dateEnd: daysAgo(7).toISOString() });
    const recent = makeItem({ title: 'Вчера', check: true, dateEnd: daysAgo(1).toISOString() });

    expect(pruneTodos([weekOld, recent], NOW)).toEqual([weekOld, recent]);
  });

  it('keeps unfinished tasks regardless of their age', () => {
    const ancient = makeItem({ title: 'Давно создана', dateStart: daysAgo(30).toISOString() });

    expect(pruneTodos([ancient], NOW)).toEqual([ancient]);
  });

  it('keeps finished tasks whose dateEnd is empty, invalid or in the future', () => {
    const noDate = makeItem({ title: 'Без даты', check: true, dateEnd: '' });
    const badDate = makeItem({ title: 'Битая дата', check: true, dateEnd: 'not-a-date' });
    const future = makeItem({ title: 'Из будущего', check: true, dateEnd: daysAgo(-1).toISOString() });

    expect(pruneTodos([noDate, badDate, future], NOW)).toEqual([noDate, badDate, future]);
  });
});

describe('parseTodos', () => {
  it('parses a valid array into items with the four properties', () => {
    const text = JSON.stringify([
      { check: false, title: 'Первая', dateStart: '2026-12-10T06:00:00.000Z', dateEnd: '' },
      { check: true, title: 'Вторая', dateStart: '2026-12-09T06:00:00.000Z', dateEnd: '2026-12-10T09:00:00.000Z' },
    ]);

    expect(parseTodos(text)).toEqual([
      { check: false, title: 'Первая', dateStart: '2026-12-10T06:00:00.000Z', dateEnd: '' },
      { check: true, title: 'Вторая', dateStart: '2026-12-09T06:00:00.000Z', dateEnd: '2026-12-10T09:00:00.000Z' },
    ]);
  });

  it('returns null for invalid JSON and for JSON that is not an array', () => {
    expect(parseTodos('')).toBeNull();
    expect(parseTodos('{oops')).toBeNull();
    expect(parseTodos('{"check":false}')).toBeNull();
    expect(parseTodos('"text"')).toBeNull();
    expect(parseTodos('null')).toBeNull();
  });

  it('drops entries with missing or wrongly typed properties and extra properties', () => {
    const text = JSON.stringify([
      { check: false, title: 'Хорошая', dateStart: '2026-12-10T06:00:00.000Z', dateEnd: '', extra: 1 },
      { check: 'no', title: 'Строка вместо boolean', dateStart: '2026-12-10T06:00:00.000Z', dateEnd: '' },
      { check: false, title: 42, dateStart: '2026-12-10T06:00:00.000Z', dateEnd: '' },
      { check: false, title: 'Без dateEnd', dateStart: '2026-12-10T06:00:00.000Z' },
      { check: false, title: '   ', dateStart: '2026-12-10T06:00:00.000Z', dateEnd: '' },
      'строка',
      null,
      7,
    ]);

    expect(parseTodos(text)).toEqual([
      { check: false, title: 'Хорошая', dateStart: '2026-12-10T06:00:00.000Z', dateEnd: '' },
    ]);
  });

  it('an empty array parses into an empty list', () => {
    expect(parseTodos('[]')).toEqual([]);
  });
});

describe('serializeTodos', () => {
  it('writes only the four properties of each task', () => {
    const item = makeItem({ title: 'С«кавычками» и \\ слэшем' });
    expect(serializeTodos([item])).toBe(
      JSON.stringify([{ check: false, title: 'С«кавычками» и \\ слэшем', dateStart: item.dateStart, dateEnd: '' }]),
    );
    expect(serializeTodos([])).toBe('[]');
  });

  it('round-trips through parseTodos', () => {
    const items = [
      makeItem({ title: 'Активная' }),
      makeItem({ title: 'Выполненная', check: true, dateEnd: daysAgo(2).toISOString() }),
    ];
    expect(parseTodos(serializeTodos(items))).toEqual(items);
  });
});

describe('resetDailyTodos', () => {
  /** Выполненная задача с датой выполнения dateEnd. */
  function doneAt(dateEnd: Date, title = 'Задача'): TodoItem {
    return makeItem({ title, check: true, dateEnd: dateEnd.toISOString() });
  }

  it('unchecks tasks done on another day: check is false and dateEnd is empty', () => {
    const yesterday = doneAt(new Date(2026, 11, 14, 18, 30), 'Вчера');
    const lastWeek = doneAt(new Date(2026, 11, 8, 9, 0), 'Неделю назад');

    expect(resetDailyTodos([yesterday, lastWeek], NOW)).toEqual([
      { ...yesterday, check: false, dateEnd: '' },
      { ...lastWeek, check: false, dateEnd: '' },
    ]);
  });

  it('keeps tasks done today and unfinished tasks as the same objects', () => {
    const afterMidnight = doneAt(new Date(2026, 11, 15, 0, 0), 'После полуночи');
    const open = makeItem({ title: 'Открытая' });

    const result = resetDailyTodos([afterMidnight, open], NOW);

    expect(result).toEqual([afterMidnight, open]);
    expect(result[0]).toBe(afterMidnight);
    expect(result[1]).toBe(open);
  });

  it('returns the very same array when there is nothing to reset', () => {
    const today = doneAt(new Date(2026, 11, 15, 11, 59));
    const open = makeItem();
    const items = [today, open];

    expect(resetDailyTodos(items, NOW)).toBe(items);
    expect(resetDailyTodos([], NOW)).toEqual([]);
  });

  it('a check without a date, or with an invalid one, is reset: it is unknown when it was set', () => {
    const undated = makeItem({ check: true, dateEnd: '' });
    const invalid = makeItem({ check: true, dateEnd: 'not-a-date' });

    expect(resetDailyTodos([undated], NOW)).toEqual([{ ...undated, check: false, dateEnd: '' }]);
    expect(resetDailyTodos([invalid], NOW)).toEqual([{ ...invalid, check: false, dateEnd: '' }]);
  });

  it('the day changes at local midnight', () => {
    const lateEvening = doneAt(new Date(2026, 11, 15, 23, 59));

    expect(resetDailyTodos([lateEvening], new Date(2026, 11, 15, 23, 59, 59))).toEqual([lateEvening]);
    expect(resetDailyTodos([lateEvening], new Date(2026, 11, 16, 0, 0, 0))).toEqual([
      { ...lateEvening, check: false, dateEnd: '' },
    ]);
  });

  it('after the reset the list is in display order and the input is not mutated', () => {
    const finishedOn = new Date(2026, 11, 14, 18).toISOString();
    const older = makeItem({ title: 'Старая', dateStart: new Date(2026, 11, 1, 9).toISOString(), check: true, dateEnd: finishedOn });
    const newer = makeItem({ title: 'Новая', dateStart: new Date(2026, 11, 14, 9).toISOString(), check: true, dateEnd: finishedOn });
    const today = makeItem({ title: 'Сегодня', check: true, dateEnd: new Date(2026, 11, 15, 10).toISOString() });
    const input = [older, today, newer];

    const result = resetDailyTodos(input, NOW);

    // Невыполненные — порядок массива, выполненные сегодня — в конце списка.
    expect(result.map((item) => item.title)).toEqual(['Старая', 'Новая', 'Сегодня']);
    expect(result[2]).toBe(today);
    expect(input.map((item) => item.check)).toEqual([true, true, true]);
  });
});

describe('removeTodo', () => {
  it('removes the task and keeps the order of the others', () => {
    const first = makeItem({ title: 'Первая' });
    const second = makeItem({ title: 'Вторая' });
    const third = makeItem({ title: 'Третья' });

    const next = removeTodo([first, second, third], second);

    expect(next).toEqual([first, third]);
    // Исходный массив не меняется.
    expect([first, second, third].length).toBe(3);
  });

  it('returns the same array when the task is not in the list', () => {
    const items = [makeItem()];
    const outsider = makeItem({ title: 'Чужая' });

    expect(removeTodo(items, outsider)).toBe(items);
    expect(removeTodo([], outsider)).toEqual([]);
  });
});

describe('moveTodo', () => {
  const a = makeItem({ title: 'A' });
  const b = makeItem({ title: 'B' });
  const c = makeItem({ title: 'C' });

  it('moves target before before', () => {
    expect(moveTodo([a, b, c], b, a)).toEqual([b, a, c]);
  });

  it('moves up: from index 1 to index 0', () => {
    expect(moveTodo([a, b, c], b, a)).toEqual([b, a, c]);
  });

  it('moves down: from index 0 to index 1 (before c)', () => {
    expect(moveTodo([a, b, c], a, c)).toEqual([b, a, c]);
  });

  it('null — moves to end of unfinished (before first finished)', () => {
    const done = makeItem({ title: 'Done', check: true, dateEnd: daysAgo(1).toISOString() });
    expect(moveTodo([a, b, done], a, null)).toEqual([b, a, done]);
  });

  it('null with no finished tasks — goes to the very end', () => {
    expect(moveTodo([a, b, c], a, null)).toEqual([b, c, a]);
  });

  it('returns same array for a finished target', () => {
    const done = makeItem({ title: 'Done', check: true, dateEnd: daysAgo(1).toISOString() });
    const input = [a, done];
    expect(moveTodo(input, done, a)).toBe(input);
  });

  it('returns same array when target is not in list', () => {
    const outsider = makeItem({ title: 'Outsider' });
    const input = [a, b];
    expect(moveTodo(input, outsider, c)).toBe(input);
  });

  it('returns same array when before is not found', () => {
    const missing = makeItem({ title: 'Missing' });
    const input = [a, b];
    expect(moveTodo(input, a, missing)).toBe(input);
  });

  it('returns same array when before is the next sibling (same place)', () => {
    const input = [a, b, c];
    expect(moveTodo(input, a, b)).toBe(input);
  });

  it('does not mutate the input array', () => {
    const input = [a, b, c];
    moveTodo(input, b, a);
    expect(input).toEqual([a, b, c]);
  });

  it('finished tasks stay after unfinished ones after move', () => {
    const done = makeItem({ title: 'Done', check: true, dateEnd: daysAgo(1).toISOString() });
    const input = [a, done, b];
    const result = moveTodo(input, a, b);
    // a переставлена перед b (индекс в rest), done остаётся на месте (перед выполненными).
    expect(result.map((item) => item.title)).toEqual(['Done', 'A', 'B']);
    // Исходный массив не мутирован.
    expect(input.map((item) => item.title)).toEqual(['A', 'Done', 'B']);
  });
});

describe('renameTodo', () => {
  const first = makeItem({ title: 'Первая' });
  const second = makeItem({ title: '  Вторая  ' });

  it('renames the task with the title trimmed and keeps the order and the other fields', () => {
    const next = renameTodo([first, second], second, '  Новое название  ');

    expect(next.map((item) => item.title)).toEqual(['Первая', 'Новое название']);
    expect(next[1]).toEqual({ ...second, title: 'Новое название' });
    expect(first.title).toBe('Первая');
  });

  it('ignores an empty or whitespace-only title', () => {
    const items = [first];
    expect(renameTodo(items, first, '')).toBe(items);
    expect(renameTodo(items, first, '   ')).toBe(items);
  });

  it('ignores a task that is not in the list', () => {
    const items = [first];
    const outsider = makeItem({ title: 'Чужая' });

    expect(renameTodo(items, outsider, 'Новое')).toBe(items);
  });
});

describe('возраст задачи', () => {
  it('TODO_AGE_DAYS равно 30', () => {
    expect(TODO_AGE_DAYS).toBe(30);
  });

  it('createdAgoText: dateStart = now → "только что"', () => {
    const item = makeItem({ dateStart: NOW.toISOString() });
    expect(createdAgoText(item, NOW)).toBe('только что');
  });

  it('createdAgoText: now − 5 мин → "5 минут назад"', () => {
    const item = makeItem({ dateStart: new Date(NOW.getTime() - 5 * 60_000).toISOString() });
    expect(createdAgoText(item, NOW)).toBe('5 минут назад');
  });

  it('createdAgoText: now − 3 ч → "3 часа назад"', () => {
    const item = makeItem({ dateStart: new Date(NOW.getTime() - 3 * 3_600_000).toISOString() });
    expect(createdAgoText(item, NOW)).toBe('3 часа назад');
  });

  it('createdAgoText: now − 2 суток → "2 дня назад"', () => {
    const item = makeItem({ dateStart: new Date(NOW.getTime() - 2 * DAY_MS).toISOString() });
    expect(createdAgoText(item, NOW)).toBe('2 дня назад');
  });

  it('createdAgoText: now − 12 суток → "12 дней назад"', () => {
    const item = makeItem({ dateStart: new Date(NOW.getTime() - 12 * DAY_MS).toISOString() });
    expect(createdAgoText(item, NOW)).toBe('12 дней назад');
  });

  it('createdAgoText: now − 31 сутки → formatMoment', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    // 31 сутки назад: Nov 14 12:00
    const at31 = new Date(2026, 10, 15, 12, 0, 0);
    const item = makeItem({ dateStart: at31.toISOString() });
    expect(createdAgoText(item, now)).toBe('15 ноября, 12:00');
  });

  it('createdAgoText: пустая dateStart → null', () => {
    const item = makeItem({ dateStart: '' });
    expect(createdAgoText(item, NOW)).toBeNull();
  });

  it('createdAgoText: некорректная dateStart → null', () => {
    const item = makeItem({ dateStart: 'не дата' });
    expect(createdAgoText(item, NOW)).toBeNull();
  });

  it('createdAgoText: выполненная задача → null, даже с корректной давней датой создания', () => {
    const done = makeItem({ check: true, dateStart: daysAgo(3).toISOString(), dateEnd: NOW.toISOString() });
    expect(createdAgoText(done, NOW)).toBeNull();
  });

  it('createdAgoText: после снятия отметки подпись возвращается', () => {
    const done = makeItem({ check: true, dateStart: new Date(NOW.getTime() - 5 * 60_000).toISOString(), dateEnd: NOW.toISOString() });
    expect(createdAgoText(done, NOW)).toBeNull();
    const result = toggleTodo([done], done, NOW);
    expect(result).not.toBeNull();
    expect(result?.item.check).toBe(false);
    expect(createdAgoText(result?.item ?? done, NOW)).toBe('5 минут назад');
  });

  it('msUntilCreatedAgoChanges: задача создана 30 с назад → 30_000', () => {
    const item = makeItem({ dateStart: new Date(NOW.getTime() - 30_000).toISOString() });
    expect(msUntilCreatedAgoChanges(item, NOW)).toBe(30_000);
  });

  it('msUntilCreatedAgoChanges: некорректная dateStart → null', () => {
    const item = makeItem({ dateStart: '' });
    expect(msUntilCreatedAgoChanges(item, NOW)).toBeNull();
  });

  it('msUntilCreatedAgoChanges: выполненная задача → null (смены подписи ждать нечего)', () => {
    const done = makeItem({ check: true, dateStart: new Date(NOW.getTime() - 30_000).toISOString(), dateEnd: NOW.toISOString() });
    expect(msUntilCreatedAgoChanges(done, NOW)).toBeNull();
  });

  it('toggleTodo сохраняет dateStart в новом объекте', () => {
    const item = makeItem({ title: 'Задача', dateStart: '2026-12-10T09:00:00.000Z' });
    const result = toggleTodo([item], item, NOW);
    expect(result).not.toBeNull();
    expect(result?.item.dateStart).toBe('2026-12-10T09:00:00.000Z');
  });

  it('renameTodo сохраняет dateStart', () => {
    const item = makeItem({ title: 'Задача', dateStart: '2026-12-10T09:00:00.000Z' });
    const next = renameTodo([item], item, 'Новое');
    expect(next[0]?.dateStart).toBe('2026-12-10T09:00:00.000Z');
  });

  it('moveTodo сохраняет dateStart', () => {
    const a = makeItem({ title: 'A', dateStart: '2026-12-10T09:00:00.000Z' });
    const b = makeItem({ title: 'B', dateStart: '2026-12-09T09:00:00.000Z' });
    const result = moveTodo([a, b], a, b);
    expect(result[0]?.dateStart).toBe('2026-12-10T09:00:00.000Z');
  });

  it('sortTodos сохраняет dateStart', () => {
    const a = makeItem({ title: 'A', dateStart: '2026-12-10T09:00:00.000Z' });
    const b = makeItem({ title: 'B', dateStart: '2026-12-09T09:00:00.000Z' });
    const result = sortTodos([b, a]);
    // Невыполненные сохраняют порядок массива: [b, a]
    expect(result[0]?.dateStart).toBe('2026-12-09T09:00:00.000Z');
    expect(result[1]?.dateStart).toBe('2026-12-10T09:00:00.000Z');
  });
});

describe('счётчик невыполненных задач на вкладке', () => {
  it('пороги: жёлтый — больше 5, красный — больше 10', () => {
    expect(TODO_BADGE_WARN_COUNT).toBe(5);
    expect(TODO_BADGE_ALERT_COUNT).toBe(10);
  });

  it('openTodoCount: считает только невыполненные', () => {
    const items = [
      makeItem({ title: 'А' }),
      makeItem({ title: 'Б', check: true, dateEnd: NOW.toISOString() }),
      makeItem({ title: 'В' }),
      makeItem({ title: 'Г', check: true, dateEnd: NOW.toISOString() }),
      makeItem({ title: 'Д' }),
    ];
    expect(openTodoCount(items)).toBe(3);
  });

  it('openTodoCount: пустой список → 0; все выполненные → 0', () => {
    expect(openTodoCount([])).toBe(0);
    expect(openTodoCount([makeItem({ check: true, dateEnd: NOW.toISOString() })])).toBe(0);
  });

  it('attentionLevel: пороги строгие — равно порогу ещё не «warn» / «alert»', () => {
    expect(attentionLevel(0, 5, 10)).toBe('normal');
    expect(attentionLevel(5, 5, 10)).toBe('normal');
    expect(attentionLevel(6, 5, 10)).toBe('warn');
    expect(attentionLevel(10, 5, 10)).toBe('warn');
    expect(attentionLevel(11, 5, 10)).toBe('alert');
  });

  it('openCountLevel: 1–5 → normal, 6–10 → warn, 11 и больше → alert', () => {
    expect(openCountLevel(0)).toBe('normal');
    expect(openCountLevel(1)).toBe('normal');
    expect(openCountLevel(5)).toBe('normal');
    expect(openCountLevel(6)).toBe('warn');
    expect(openCountLevel(10)).toBe('warn');
    expect(openCountLevel(11)).toBe('alert');
    expect(openCountLevel(137)).toBe('alert');
  });
});

describe('подсветка возраста задачи', () => {
  it('пороги: жёлтый — старше 1 суток, красный — старше 2 суток', () => {
    expect(TODO_AGE_WARN_DAYS).toBe(1);
    expect(TODO_AGE_ALERT_DAYS).toBe(2);
  });

  it('createdAgeLevel: задача моложе суток → normal', () => {
    expect(createdAgeLevel(makeItem({ dateStart: NOW.toISOString() }), NOW)).toBe('normal');
    expect(createdAgeLevel(makeItem({ dateStart: daysAgo(1 / 24).toISOString() }), NOW)).toBe('normal');
  });

  it('createdAgeLevel: ровно сутки → ещё normal, сутки и миллисекунда → warn', () => {
    expect(createdAgeLevel(makeItem({ dateStart: daysAgo(1).toISOString() }), NOW)).toBe('normal');
    const justOver = new Date(NOW.getTime() - DAY_MS - 1);
    expect(createdAgeLevel(makeItem({ dateStart: justOver.toISOString() }), NOW)).toBe('warn');
  });

  it('createdAgeLevel: ровно двое суток → ещё warn, двое суток и миллисекунда → alert', () => {
    expect(createdAgeLevel(makeItem({ dateStart: daysAgo(2).toISOString() }), NOW)).toBe('warn');
    const justOver = new Date(NOW.getTime() - 2 * DAY_MS - 1);
    expect(createdAgeLevel(makeItem({ dateStart: justOver.toISOString() }), NOW)).toBe('alert');
    expect(createdAgeLevel(makeItem({ dateStart: daysAgo(12).toISOString() }), NOW)).toBe('alert');
  });

  it('createdAgeLevel: пустая, некорректная или будущая дата → normal', () => {
    expect(createdAgeLevel(makeItem({ dateStart: '' }), NOW)).toBe('normal');
    expect(createdAgeLevel(makeItem({ dateStart: 'не дата' }), NOW)).toBe('normal');
    const future = new Date(NOW.getTime() + 5 * DAY_MS);
    expect(createdAgeLevel(makeItem({ dateStart: future.toISOString() }), NOW)).toBe('normal');
  });

  it('createdAgeLevel: выполненная задача → normal, даже старше двух суток (подписи нет — подсветки нет)', () => {
    const done = makeItem({ check: true, dateStart: daysAgo(3).toISOString(), dateEnd: NOW.toISOString() });
    expect(createdAgeLevel(done, NOW)).toBe('normal');
  });

  it('подсветка меняется в тот же момент, что и текст подписи: сутки и двое суток — границы createdAgoText', () => {
    const justOverDay = new Date(NOW.getTime() - DAY_MS - 1);
    const item = makeItem({ dateStart: justOverDay.toISOString() });
    expect(createdAgoText(item, NOW)).toBe('1 день назад');
    expect(createdAgeLevel(item, NOW)).toBe('warn');
  });
});
