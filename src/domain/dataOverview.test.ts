import { describe, expect, it } from 'vitest';
import {
  countItems,
  diffSections,
  itemName,
  itemNames,
  overviewSections,
} from './dataOverview';
import type { ConfigSection } from './dataOverview';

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
});
