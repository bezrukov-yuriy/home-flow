import { describe, expect, it } from 'vitest';
import {
  NO_VISIBLE_DIFFERENCE,
  countItems,
  diffSections,
  itemDetails,
  itemName,
  itemNames,
  overviewSections,
  parseItems,
  sectionDifferenceLines,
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
