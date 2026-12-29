import { describe, expect, it } from 'vitest';
import {
  NO_VISIBLE_DIFFERENCE,
  countItems,
  diffSections,
  diffTaskPairs,
  itemDetails,
  itemName,
  itemNames,
  overviewSections,
  parseItems,
  restoreChanges,
  sectionDifferenceLines,
  taskDiffRows,
} from './dataOverview';
import type { ConfigSection, SectionDifference } from './dataOverview';

/** Сужает T | null к T после проверки expect().not.toBeNull(). */
function notNull<T>(value: T | null): NonNullable<T> {
  expect(value).not.toBeNull();
  return value as NonNullable<T>;
}

describe('itemName', () => {
  it('returns trimmed string for string input', () => {
    expect(itemName('  hello  ')).toBe('hello');
    expect(itemName('')).toBe('');
  });

  it('returns title for object with title', () => {
    expect(itemName({ title: 'встать' })).toBe('встать');
    expect(itemName({ title: '  купить молоко  ' })).toBe('купить молоко');
  });

  it('prefers title over name', () => {
    expect(itemName({ title: 'title', name: 'name' })).toBe('title');
  });

  it('falls back to name when no title', () => {
    expect(itemName({ name: 'огурцы' })).toBe('огурцы');
  });

  it('adds time prefix when time is a string', () => {
    expect(itemName({ time: '09:00', title: 'встать' })).toBe('09:00 встать');
    expect(itemName({ time: '  08:30  ', title: 'завтрак' })).toBe('08:30 завтрак');
  });

  it('skips empty time', () => {
    expect(itemName({ time: '', title: 'встать' })).toBe('встать');
    expect(itemName({ time: '  ', title: 'встать' })).toBe('встать');
  });

  it('skips empty title/name even with time', () => {
    expect(itemName({ time: '09:00', title: '' })).toBe('');
    expect(itemName({ time: '09:00', name: '' })).toBe('');
  });

  it('returns empty for invalid types', () => {
    expect(itemName(42)).toBe('');
    expect(itemName(null)).toBe('');
    expect(itemName(undefined)).toBe('');
    expect(itemName([1, 2])).toBe('');
    expect(itemName({ foo: 'bar' })).toBe('');
    expect(itemName({ time: '09:00', title: 123 })).toBe('');
  });
});

describe('itemNames', () => {
  it('returns empty array for null/undefined/empty', () => {
    expect(itemNames(null)).toEqual([]);
    expect(itemNames(undefined)).toEqual([]);
    expect(itemNames('')).toEqual([]);
    expect(itemNames('  ')).toEqual([]);
  });

  it('parses JSON array and returns itemNames', () => {
    const json = '[{"time":"09:00","title":"встать"},{"name":"огурцы"}]';
    expect(itemNames(json)).toEqual(['09:00 встать', 'огурцы']);
  });

  it('drops empty names from JSON array', () => {
    const json = '[{"title":""}, {"title":"ok"}, null, 42]';
    expect(itemNames(json)).toEqual(['ok']);
  });

  it('handles non-JSON text: splits by lines', () => {
    expect(itemNames('line1\nline2\nline3')).toEqual(['line1', 'line2', 'line3']);
    expect(itemNames('a\n\nb')).toEqual(['a', 'b']);
  });

  it('handles JSON that is not an array: splits by lines', () => {
    expect(itemNames('{"foo":"bar"}')).toEqual(['{"foo":"bar"}']);
    expect(itemNames('{"a":1}\n{"b":2}')).toEqual(['{"a":1}', '{"b":2}']);
  });
});

describe('parseItems', () => {
  it('returns empty array for null/undefined/empty', () => {
    expect(parseItems(null)).toEqual([]);
    expect(parseItems(undefined)).toEqual([]);
    expect(parseItems('')).toEqual([]);
    expect(parseItems('  ')).toEqual([]);
    expect(parseItems('[]')).toEqual([]);
  });

  it('returns the elements of a JSON array as they are', () => {
    expect(parseItems('[{"title":"a"},"b",3,null]')).toEqual([{ title: 'a' }, 'b', 3, null]);
  });

  it('non-JSON text and JSON that is not an array: non-empty trimmed lines', () => {
    expect(parseItems(' a\n\n  b ')).toEqual(['a', 'b']);
    expect(parseItems('{"a":1}')).toEqual(['{"a":1}']);
    expect(parseItems('single')).toEqual(['single']);
  });
});

describe('itemDetails', () => {
  it('task: done or not done', () => {
    expect(itemDetails({ check: true, title: 'x', dateStart: '', dateEnd: '' })).toBe('выполнена');
    expect(itemDetails({ check: false, title: 'x', dateStart: '', dateEnd: '' })).toBe('не выполнена');
    expect(itemDetails({ title: 'x' })).toBe('не выполнена');
  });

  it('product: count with unit and the bought mark', () => {
    expect(itemDetails({ name: 'огурцы', count: 2, unit: 'кг', check: false })).toBe('2 кг');
    expect(itemDetails({ name: 'яйца', count: 10, unit: '', check: true })).toBe('10, куплено');
    expect(itemDetails({ name: 'молоко', count: 1, unit: 'л', check: true })).toBe('1 л, куплено');
    expect(itemDetails({ name: 'молоко', count: 1.5, unit: 'л', check: false })).toBe('1.5 л');
    expect(itemDetails({ name: 'хлеб', unit: 'шт', check: false })).toBe('шт');
    expect(itemDetails({ name: 'соль', check: true })).toBe('куплено');
  });

  it('schedule event: the icon', () => {
    expect(itemDetails({ icon: '🌅', title: 'встать', time: '09:00' })).toBe('метка 🌅');
    expect(itemDetails({ icon: '', title: 'встать', time: '09:00' })).toBe('без метки');
    expect(itemDetails({ title: 'встать', time: '09:00' })).toBe('без метки');
  });

  it('strings and unknown shapes: empty string', () => {
    expect(itemDetails('a')).toBe('');
    expect(itemDetails(42)).toBe('');
    expect(itemDetails(null)).toBe('');
    expect(itemDetails([1])).toBe('');
    expect(itemDetails({ foo: 'bar' })).toBe('');
  });
});

describe('countItems', () => {
  it('returns 0 for null/undefined/empty', () => {
    expect(countItems(null)).toBe(0);
    expect(countItems(undefined)).toBe(0);
    expect(countItems('')).toBe(0);
    expect(countItems('  ')).toBe(0);
  });

  it('returns JSON array length regardless of names', () => {
    expect(countItems('[]')).toBe(0);
    expect(countItems('[1,2,3]')).toBe(3);
    expect(countItems('[{"title":"x"}]')).toBe(1);
  });

  it('counts non-empty lines for non-JSON text', () => {
    expect(countItems('a\nb\nc')).toBe(3);
    expect(countItems('a\n\nb')).toBe(2);
    expect(countItems('single')).toBe(1);
  });

  it('counts non-empty lines for JSON object (not array)', () => {
    expect(countItems('{"a":1}')).toBe(1);
    expect(countItems('{"a":1}\n{"b":2}')).toBe(2);
  });
});

describe('overviewSections', () => {
  it('returns overview in section order with correct counts', () => {
    const sections: ConfigSection[] = [
      { key: 'day-schedule', label: 'Расписание' },
      { key: 'todo-list', label: 'Задачи' },
    ];
    const values = new Map<string, string | null>([
      ['day-schedule', '[{"title":"a"},{"title":"b"}]'],
      ['todo-list', '[{"title":"x"}]'],
    ]);

    const result = overviewSections(sections, values);
    expect(result).toEqual([
      { key: 'day-schedule', label: 'Расписание', count: 2 },
      { key: 'todo-list', label: 'Задачи', count: 1 },
    ]);
  });

  it('missing key returns count 0', () => {
    const sections: ConfigSection[] = [{ key: 'day-schedule', label: 'Расписание' }];
    const values = new Map<string, string | null>();

    expect(overviewSections(sections, values)).toEqual([
      { key: 'day-schedule', label: 'Расписание', count: 0 },
    ]);
  });
});

describe('diffSections', () => {
  function local(...pairs: readonly [string, string | null][]): Map<string, string | null> {
    return new Map(pairs);
  }

  function cloudMap(...pairs: readonly [string, string][]): Map<string, string> {
    return new Map(pairs);
  }

  const sections: ConfigSection[] = [
    { key: 'day-schedule', label: 'Расписание' },
    { key: 'todo-list', label: 'Задачи' },
  ];

  it('unchanged section with same values returns changed false and empty only lists', () => {
    const s1 = '[{"time":"09:00","icon":"🌅","title":"встать"}]';
    const s2 = '[{"title":"встать","time":"09:00","icon":"🌅"}]';
    const l = local(['day-schedule', s1], ['todo-list', null]);
    const c = cloudMap(['day-schedule', s2], ['todo-list', '[]']);

    const result = diffSections(sections, l, c);
    const row = notNull(result[0]);
    expect(row.changed).toBe(false);
    expect(row.localOnly).toEqual([]);
    expect(row.cloudOnly).toEqual([]);
    expect(row.localCount).toBe(1);
    expect(row.cloudCount).toBe(1);
  });

  it('empty values are equal: empty text vs [] vs null', () => {
    // Cloud stores strings only; null from local maps to '' in cloud via readConfigValues.
    // But in diffSections, cloud values come as strings from the map.
    // '' vs '[]' vs null (as stored text '') — all considered empty by isStoredValueEmpty.
    const l = local(['day-schedule', ''], ['todo-list', '[]']);
    const c = cloudMap(['day-schedule', '[]'], ['todo-list', '']);

    const result = diffSections(sections, l, c);
    const a = notNull(result[0]);
    const b = notNull(result[1]);
    expect(a.changed).toBe(false);
    expect(b.changed).toBe(false);
  });

  it('different counts produce changed true', () => {
    const l = local(['day-schedule', '[{"title":"a"},{"title":"b"}]'], ['todo-list', null]);
    const c = cloudMap(['day-schedule', '[{"title":"a"}]'], ['todo-list', '[]']);

    const result = diffSections(sections, l, c);
    const row = notNull(result[0]);
    expect(row.changed).toBe(true);
    expect(row.localCount).toBe(2);
    expect(row.cloudCount).toBe(1);
  });

  it('multiset difference with repeats', () => {
    // local: [a, b, a], cloud: [a, c] → localOnly: [b, a], cloudOnly: [c]
    const l = local(['day-schedule', '[{"title":"a"},{"title":"b"},{"title":"a"}]']);
    const c = cloudMap(['day-schedule', '[{"title":"a"},{"title":"c"}]']);

    const result = diffSections(sections, l, c);
    const row = notNull(result[0]);
    expect(row.localOnly).toEqual(['b', 'a']);
    expect(row.cloudOnly).toEqual(['c']);
  });

  it('schedule items named with time prefix', () => {
    const l = local(['day-schedule', '[{"time":"09:00","title":"встать"},{"time":"10:00","title":"завтрак"}]']);
    const c = cloudMap(['day-schedule', '[{"time":"09:00","title":"встать"},{"time":"11:00","title":"обед"}]']);

    const result = diffSections(sections, l, c);
    const row = notNull(result[0]);
    expect(row.localOnly).toEqual(['10:00 завтрак']);
    expect(row.cloudOnly).toEqual(['11:00 обед']);
  });

  it('section key missing on one side', () => {
    const l = local(['day-schedule', '[{"title":"x"}]']);
    const c = cloudMap(['day-schedule', '[]']);

    const result = diffSections(sections, l, c);
    const row = notNull(result[0]);
    expect(row.changed).toBe(true);
    expect(row.localOnly).toEqual(['x']);
    expect(row.cloudOnly).toEqual([]);
    expect(row.localCount).toBe(1);
    expect(row.cloudCount).toBe(0);
  });

  it('order of sections is preserved', () => {
    const l = local(['todo-list', null]);
    const c = cloudMap(['todo-list', '[]']);

    const result = diffSections(sections, l, c);
    const row0 = notNull(result[0]);
    const row1 = notNull(result[1]);
    expect(row0.key).toBe('day-schedule');
    expect(row1.key).toBe('todo-list');
  });

  it('unchanged section has no changedItems', () => {
    const s1 = '[{"time":"09:00","icon":"🌅","title":"встать"}]';
    const s2 = '[{"title":"встать","time":"09:00","icon":"🌅"}]';
    const row = notNull(diffSections(sections, local(['day-schedule', s1]), cloudMap(['day-schedule', s2]))[0]);

    expect(row.changed).toBe(false);
    expect(row.changedItems).toEqual([]);
  });

  it('same name, different check: changedItems with done details, nothing in only lists', () => {
    const l = local(['todo-list', '[{"check":true,"title":"a"},{"check":false,"title":"b"}]']);
    const c = cloudMap(['todo-list', '[{"check":false,"title":"a"},{"check":false,"title":"b"}]']);

    const row = notNull(diffSections(sections, l, c)[1]);
    expect(row.changed).toBe(true);
    expect(row.localOnly).toEqual([]);
    expect(row.cloudOnly).toEqual([]);
    expect(row.changedItems).toEqual([{ name: 'a', localDetails: 'выполнена', cloudDetails: 'не выполнена' }]);
  });

  it('product with the same name and different count: details carry count with unit and the bought mark', () => {
    const l = local(['todo-list', '[{"name":"огурцы","count":2,"unit":"кг","check":false},{"name":"яйца","count":10,"unit":"","check":true}]']);
    const c = cloudMap(['todo-list', '[{"name":"огурцы","count":1,"unit":"кг","check":false},{"name":"яйца","count":10,"unit":"","check":false}]']);

    const row = notNull(diffSections(sections, l, c)[1]);
    expect(row.localOnly).toEqual([]);
    expect(row.cloudOnly).toEqual([]);
    expect(row.changedItems).toEqual([
      { name: 'огурцы', localDetails: '2 кг', cloudDetails: '1 кг' },
      { name: 'яйца', localDetails: '10, куплено', cloudDetails: '10' },
    ]);
  });

  it('schedule event with the same time and title but a different icon', () => {
    const l = local(['day-schedule', '[{"icon":"🌅","title":"встать","time":"09:00"}]']);
    const c = cloudMap(['day-schedule', '[{"icon":"","title":"встать","time":"09:00"}]']);

    const row = notNull(diffSections(sections, l, c)[0]);
    expect(row.changed).toBe(true);
    expect(row.localOnly).toEqual([]);
    expect(row.cloudOnly).toEqual([]);
    expect(row.changedItems).toEqual([{ name: '09:00 встать', localDetails: 'метка 🌅', cloudDetails: 'без метки' }]);
  });

  it('key order inside a record is not a difference', () => {
    const l = local(['todo-list', '[{"check":false,"title":"b","dateStart":"x","dateEnd":""}]']);
    const c = cloudMap(['todo-list', '[{"dateEnd":"","dateStart":"x","title":"b","check":false}]']);

    const row = notNull(diffSections(sections, l, c)[1]);
    expect(row.changed).toBe(false);
    expect(row.changedItems).toEqual([]);
  });

  it('same records in a different order: changed, but no only lists and no changedItems', () => {
    const l = local(['todo-list', '[{"check":false,"title":"a"},{"check":false,"title":"b"}]']);
    const c = cloudMap(['todo-list', '[{"check":false,"title":"b"},{"check":false,"title":"a"}]']);

    const row = notNull(diffSections(sections, l, c)[1]);
    expect(row.changed).toBe(true);
    expect(row.localOnly).toEqual([]);
    expect(row.cloudOnly).toEqual([]);
    expect(row.changedItems).toEqual([]);
  });

  it('a difference hidden in details: same name, same check, different dates', () => {
    const l = local(['todo-list', '[{"check":false,"title":"a","dateStart":"2026-12-01","dateEnd":""}]']);
    const c = cloudMap(['todo-list', '[{"check":false,"title":"a","dateStart":"2026-12-02","dateEnd":""}]']);

    const row = notNull(diffSections(sections, l, c)[1]);
    expect(row.changed).toBe(true);
    expect(row.changedItems).toEqual([{ name: 'a', localDetails: 'не выполнена', cloudDetails: 'не выполнена' }]);
  });

  it('repeated names pair in order: one pair changed, the other equal, the extra one is only here', () => {
    // local: [a done, a not done, a done], cloud: [a not done, a not done]
    const a = (check: boolean) => `{"check":${check},"title":"a"}`;
    const l = local(['todo-list', `[${a(true)},${a(false)},${a(true)}]`]);
    const c = cloudMap(['todo-list', `[${a(false)},${a(false)}]`]);

    const row = notNull(diffSections(sections, l, c)[1]);
    expect(row.localOnly).toEqual(['a']);
    expect(row.cloudOnly).toEqual([]);
    expect(row.changedItems).toEqual([{ name: 'a', localDetails: 'выполнена', cloudDetails: 'не выполнена' }]);
  });

  it('records without a name never pair and stay out of the lists', () => {
    const l = local(['todo-list', '[{"title":""},{"title":"b"}]']);
    const c = cloudMap(['todo-list', '[{"title":""},{"title":"b"}]']);

    const row = notNull(diffSections(sections, l, c)[1]);
    expect(row.changed).toBe(false);
    expect(row.localOnly).toEqual([]);
    expect(row.cloudOnly).toEqual([]);
    expect(row.changedItems).toEqual([]);
  });
});

describe('sectionDifferenceLines', () => {
  const diff: SectionDifference = {
    key: 'todo-list',
    label: 'Задачи',
    localCount: 3,
    cloudCount: 3,
    changed: true,
    localOnly: ['купить молоко'],
    cloudOnly: ['полить цветы'],
    changedItems: [
      { name: 'позвонить маме', localDetails: 'выполнена', cloudDetails: 'не выполнена' },
      { name: 'то же', localDetails: 'не выполнена', cloudDetails: 'не выполнена' },
    ],
  };

  it('local card: own only-records first, then changed details with this side named first', () => {
    expect(sectionDifferenceLines(diff, 'local')).toEqual([
      '«купить молоко» — только здесь',
      '«позвонить маме» — в браузере выполнена, в облаке не выполнена',
    ]);
  });

  it('cloud card: its own only-records and the sides swapped', () => {
    expect(sectionDifferenceLines(diff, 'cloud')).toEqual([
      '«полить цветы» — только здесь',
      '«позвонить маме» — в облаке не выполнена, в браузере выполнена',
    ]);
  });

  it('equal details (a hidden difference) are not listed', () => {
    const hidden: SectionDifference = { ...diff, localOnly: [], cloudOnly: [], changedItems: [notNull(diff.changedItems[1])] };
    expect(sectionDifferenceLines(hidden, 'local')).toEqual([]);
    expect(sectionDifferenceLines(hidden, 'cloud')).toEqual([]);
  });

  it('no visible lines for a section that differs only in order', () => {
    const reordered: SectionDifference = { ...diff, localOnly: [], cloudOnly: [], changedItems: [] };
    expect(sectionDifferenceLines(reordered, 'local')).toEqual([]);
  });

  it('the common explanation names order and dates', () => {
    expect(NO_VISIBLE_DIFFERENCE).toBe('Записи те же — отличается только порядок или даты');
  });
});

describe('diffTaskPairs и taskDiffRows — задачи в окне конфликта', () => {
  const task = (check: boolean, title: string, dateStart = '2026-12-15T09:00:00.000Z', dateEnd = ''): unknown => ({
    check, title, dateStart, dateEnd,
  });

  const event = (title: string, time: string, icon = ''): unknown => ({ title, time, icon });
  const product = (name: string, count: number): unknown => ({ name, count, unit: '', check: false });
  const str = (s: string): unknown => s;

  it('a task only in local returns local with done:false and cloud:null', () => {
    const localItems = [task(false, 'Купить молоко')];
    const cloudItems: unknown[] = [];

    const result = diffTaskPairs(localItems, cloudItems);
    expect(result).toEqual([{ title: 'Купить молоко', local: { done: false }, cloud: null }]);
  });

  it('a task only in cloud returns local:null and cloud with done:true', () => {
    const localItems: unknown[] = [];
    const cloudItems = [task(true, 'Полить цветы')];

    const result = diffTaskPairs(localItems, cloudItems);
    expect(result).toEqual([{ title: 'Полить цветы', local: null, cloud: { done: true } }]);
  });

  it('a pair with different check shows both sides', () => {
    const localItems = [task(true, 'Позвонить врачу')];
    const cloudItems = [task(false, 'Позвонить врачу')];

    const result = diffTaskPairs(localItems, cloudItems);
    expect(result).toEqual([{ title: 'Позвонить врачу', local: { done: true }, cloud: { done: false } }]);
  });

  it('a pair with the same check but different dates does not appear in result', () => {
    const localItems = [task(false, 'A', '2026-12-01T09:00:00.000Z')];
    const cloudItems = [task(false, 'A', '2026-12-02T09:00:00.000Z')];

    const result = diffTaskPairs(localItems, cloudItems);
    expect(result).toEqual([]);
  });

  it('schedule events and products are not treated as tasks', () => {
    const localItems = [event('встать', '09:00', '🌅'), product('огурцы', 2)];
    const cloudItems: unknown[] = [];

    const result = diffTaskPairs(localItems, cloudItems);
    expect(result).toEqual([]);
  });

  it('strings in the array are ignored', () => {
    const localItems = [str('купить хлеб'), task(false, 'Помыть посуду')];
    const cloudItems: unknown[] = [];

    const result = diffTaskPairs(localItems, cloudItems);
    expect(result).toEqual([{ title: 'Помыть посуду', local: { done: false }, cloud: null }]);
  });

  it('two tasks with the same name: first pairs with first free cloud match, the second is only-local', () => {
    // local: A(done false), A(done true); cloud: A(done true)
    const localItems = [task(false, 'A'), task(true, 'A')];
    const cloudItems = [task(true, 'A')];

    const result = diffTaskPairs(localItems, cloudItems);
    // First local A pairs with cloud A — both done:true? No: local done=false, cloud done=true → changed pair
    // Second local A has no free cloud match → only-local
    expect(result).toEqual([
      { title: 'A', local: { done: false }, cloud: { done: true } },
      { title: 'A', local: { done: true }, cloud: null },
    ]);
  });

  it('order: local tasks first in their order, then only-cloud tasks in cloud order', () => {
    const localItems = [task(false, 'B'), task(true, 'A')];
    const cloudItems = [task(true, 'C'), task(false, 'D')];

    const result = diffTaskPairs(localItems, cloudItems);
    // No names match → all are only-local/only-cloud
    // Local order first, then cloud order
    expect(result).toEqual([
      { title: 'B', local: { done: false }, cloud: null },
      { title: 'A', local: { done: true }, cloud: null },
      { title: 'C', local: null, cloud: { done: true } },
      { title: 'D', local: null, cloud: { done: false } },
    ]);
  });

  it('taskDiffRows: added on local side', () => {
    const tasks = [{ title: 'Купить молоко', local: { done: false }, cloud: null }];
    const localRows = taskDiffRows(tasks, 'local');
    expect(localRows).toEqual([
      { kind: 'added', title: 'Купить молоко', done: false, note: 'есть только в браузере' },
    ]);
    const cloudRows = taskDiffRows(tasks, 'cloud');
    expect(cloudRows).toEqual([
      { kind: 'removed', title: 'Купить молоко', done: false, note: 'есть только в браузере' },
    ]);
  });

  it('taskDiffRows: removed (only in cloud)', () => {
    const tasks = [{ title: 'Полить цветы', local: null, cloud: { done: true } }];
    const localRows = taskDiffRows(tasks, 'local');
    expect(localRows).toEqual([
      { kind: 'removed', title: 'Полить цветы', done: true, note: 'есть только в облаке' },
    ]);
    const cloudRows = taskDiffRows(tasks, 'cloud');
    expect(cloudRows).toEqual([
      { kind: 'added', title: 'Полить цветы', done: true, note: 'есть только в облаке' },
    ]);
  });

  it('taskDiffRows: changed (different check)', () => {
    const tasks = [{ title: 'Позвонить врачу', local: { done: true }, cloud: { done: false } }];
    const localRows = taskDiffRows(tasks, 'local');
    expect(localRows).toEqual([
      { kind: 'changed', title: 'Позвонить врачу', done: true, note: 'в браузере выполнена, в облаке не выполнена' },
    ]);
    const cloudRows = taskDiffRows(tasks, 'cloud');
    expect(cloudRows).toEqual([
      { kind: 'changed', title: 'Позвонить врачу', done: false, note: 'в облаке не выполнена, в браузере выполнена' },
    ]);
  });

  it('diffSections with a tasks section includes the tasks key', () => {
    const sections: ConfigSection[] = [
      { key: 'todo-list', label: 'Задачи', tasks: true },
    ];
    const local = new Map<string, string | null>([
      ['todo-list', '[{"check":false,"title":"A"},{"check":true,"title":"B"}]'],
    ]);
    const cloud = new Map<string, string>([
      ['todo-list', '[{"check":true,"title":"A"},{"check":false,"title":"C"}]'],
    ]);

    const result = diffSections(sections, local, cloud);
    const row = notNull(result[0]);
    expect('tasks' in row).toBe(true);
    expect(row.tasks).toEqual([
      { title: 'A', local: { done: false }, cloud: { done: true } },
      { title: 'B', local: { done: true }, cloud: null },
      { title: 'C', local: null, cloud: { done: false } },
    ]);
  });

  it('diffSections without a tasks flag does not include the tasks key', () => {
    const sections: ConfigSection[] = [
      { key: 'day-schedule', label: 'Расписание' },
    ];
    const local = new Map<string, string | null>([
      ['day-schedule', '[{"time":"09:00","title":"встать"}]'],
    ]);
    const cloud = new Map<string, string>([
      ['day-schedule', '[{"time":"08:00","title":"встать"}]'],
    ]);

    const result = diffSections(sections, local, cloud);
    const row = notNull(result[0]);
    expect('tasks' in row).toBe(false);
  });

  it('diffSections with a tasks section where only dates differ: tasks is empty but changed is true', () => {
    const sections: ConfigSection[] = [
      { key: 'todo-list', label: 'Задачи', tasks: true },
    ];
    const local = new Map<string, string | null>([
      ['todo-list', '[{"check":false,"title":"A","dateStart":"2026-12-01"}]'],
    ]);
    const cloud = new Map<string, string>([
      ['todo-list', '[{"check":false,"title":"A","dateStart":"2026-12-02"}]'],
    ]);

    const result = diffSections(sections, local, cloud);
    const row = notNull(result[0]);
    expect(row.changed).toBe(true);
    expect('tasks' in row).toBe(true);
    expect(row.tasks).toEqual([]);
  });
});

describe('restoreChanges', () => {
  const sections: ConfigSection[] = [
    { key: 'day-schedule', label: 'Расписание' },
    { key: 'todo-list', label: 'Задачи', tasks: true },
    { key: 'shopping-list', label: 'Покупки' },
  ];

  /** Текст списка задач: [название, выполнена]. */
  function todos(...items: Array<[string, boolean]>): string {
    return JSON.stringify(items.map(([title, check]) => ({ check, title, dateStart: '2026-12-15T09:00:00.000Z', dateEnd: '' })));
  }

  function product(name: string, count: number, unit: string, check = false): string {
    return JSON.stringify([{ name, count, unit, check }]);
  }

  it('lists only the changed sections, in the order of sections', () => {
    const current = new Map<string, string | null>([
      ['day-schedule', '[{"icon":"🌅","title":"встать","time":"09:00"}]'],
      ['todo-list', todos(['A', false])],
      ['shopping-list', product('огурцы', 1, 'кг')],
    ]);
    const version = new Map<string, string | null>([
      ['day-schedule', '[{"icon":"","title":"встать","time":"08:00"}]'],
      ['todo-list', todos(['A', true])],
      ['shopping-list', product('огурцы', 1, 'кг')],
    ]);

    const result = restoreChanges(sections, current, version);

    expect(result.map((section) => section.key)).toEqual(['day-schedule', 'todo-list']);
    expect(result.map((section) => section.label)).toEqual(['Расписание', 'Задачи']);
  });

  it('a section without task rows: added, removed and changed records in that order, without a check state', () => {
    const current = new Map<string, string | null>([
      ['shopping-list', '[{"name":"огурцы","count":1,"unit":"кг","check":false},{"name":"молоко","count":5,"unit":"л","check":false}]'],
    ]);
    const version = new Map<string, string | null>([
      ['shopping-list', '[{"name":"молоко","count":3,"unit":"л","check":false},{"name":"хлеб","count":1,"unit":"шт","check":false}]'],
    ]);

    const result = restoreChanges([notNull(sections[2])], current, version);

    expect(result).toEqual([
      {
        key: 'shopping-list',
        label: 'Покупки',
        changes: [
          { kind: 'added', title: 'хлеб', done: null, note: 'появится' },
          { kind: 'removed', title: 'огурцы', done: null, note: 'исчезнет' },
          { kind: 'changed', title: 'молоко', done: null, note: 'сейчас 5 л, в версии 3 л' },
        ],
      },
    ]);
  });

  it('a changed product compares the amount and the "куплено" flag', () => {
    const current = new Map<string, string | null>([
      ['shopping-list', '[{"name":"яйца","count":10,"unit":"","check":false},{"name":"сыр","count":200,"unit":"г","check":false}]'],
    ]);
    const version = new Map<string, string | null>([
      ['shopping-list', '[{"name":"яйца","count":10,"unit":"","check":true},{"name":"сыр","count":300,"unit":"г","check":true}]'],
    ]);

    const result = restoreChanges([notNull(sections[2])], current, version);
    const changes = notNull(result[0]).changes;

    expect(changes).toEqual([
      { kind: 'changed', title: 'яйца', done: null, note: 'сейчас 10, в версии 10, куплено' },
      { kind: 'changed', title: 'сыр', done: null, note: 'сейчас 200 г, в версии 300 г, куплено' },
    ]);
  });

  it('a tasks section: the check state is what the task becomes after the restore; a vanishing task keeps its current state', () => {
    const current = new Map<string, string | null>([
      ['todo-list', todos(['A', false], ['B', true])],
    ]);
    const version = new Map<string, string | null>([
      ['todo-list', todos(['A', true], ['C', false])],
    ]);

    const result = restoreChanges([notNull(sections[1])], current, version);

    expect(result).toEqual([
      {
        key: 'todo-list',
        label: 'Задачи',
        changes: [
          { kind: 'added', title: 'C', done: false, note: 'появится' },
          { kind: 'removed', title: 'B', done: true, note: 'исчезнет' },
          { kind: 'changed', title: 'A', done: true, note: 'сейчас не выполнена, в версии выполнена' },
        ],
      },
    ]);
  });

  it('a changed task the restore marks as not done carries done: false', () => {
    const current = new Map<string, string | null>([
      ['todo-list', todos(['A', true])],
    ]);
    const version = new Map<string, string | null>([
      ['todo-list', todos(['A', false])],
    ]);

    const changes = notNull(restoreChanges([notNull(sections[1])], current, version)[0]).changes;

    expect(changes).toEqual([
      { kind: 'changed', title: 'A', done: false, note: 'сейчас выполнена, в версии не выполнена' },
    ]);
  });

  it('a tasks section where only dates differ: the section is listed with no changes', () => {
    const current = new Map<string, string | null>([
      ['todo-list', '[{"check":false,"title":"A","dateStart":"2026-12-01T00:00:00.000Z","dateEnd":""}]'],
    ]);
    const version = new Map<string, string | null>([
      ['todo-list', '[{"check":false,"title":"A","dateStart":"2026-12-02T00:00:00.000Z","dateEnd":""}]'],
    ]);

    const result = restoreChanges([notNull(sections[1])], current, version);

    expect(result).toEqual([{ key: 'todo-list', label: 'Задачи', changes: [] }]);
    expect(NO_VISIBLE_DIFFERENCE.length).toBeGreaterThan(0);
  });

  it('a schedule event is named «time title» and the changed row compares the labels', () => {
    const current = new Map<string, string | null>([
      ['day-schedule', '[{"icon":"🌅","title":"встать","time":"09:00"},{"icon":"🚿","title":"душ","time":"09:15"}]'],
    ]);
    const version = new Map<string, string | null>([
      ['day-schedule', '[{"icon":"","title":"встать","time":"09:00"},{"icon":"🏋️","title":"зарядка","time":"07:00"}]'],
    ]);

    const changes = notNull(restoreChanges([notNull(sections[0])], current, version)[0]).changes;

    expect(changes).toEqual([
      { kind: 'added', title: '07:00 зарядка', done: null, note: 'появится' },
      { kind: 'removed', title: '09:15 душ', done: null, note: 'исчезнет' },
      { kind: 'changed', title: '09:00 встать', done: null, note: 'сейчас метка 🌅, в версии без метки' },
    ]);
  });

  it('empty current data: every record of the version is added', () => {
    const current = new Map<string, string | null>([
      ['todo-list', null],
    ]);
    const version = new Map<string, string | null>([
      ['todo-list', todos(['A', false], ['B', true])],
    ]);

    const changes = notNull(restoreChanges([notNull(sections[1])], current, version)[0]).changes;

    expect(changes).toEqual([
      { kind: 'added', title: 'A', done: false, note: 'появится' },
      { kind: 'added', title: 'B', done: true, note: 'появится' },
    ]);
  });

  it('empty current data and an empty version: no sections', () => {
    const current = new Map<string, string | null>([
      ['todo-list', null],
      ['shopping-list', '[]'],
    ]);
    const version = new Map<string, string | null>([
      ['todo-list', '[]'],
      ['shopping-list', null],
    ]);

    expect(restoreChanges(sections, current, version)).toEqual([]);
  });

  it('records without a name are not listed, but their section counts as changed', () => {
    const current = new Map<string, string | null>([
      ['shopping-list', '[""]'],
    ]);
    const version = new Map<string, string | null>([
      ['shopping-list', '[]'],
    ]);

    expect(restoreChanges([notNull(sections[2])], current, version)).toEqual([
      { key: 'shopping-list', label: 'Покупки', changes: [] },
    ]);
  });
});
