import { describe, expect, it } from 'vitest';
import type { ConfigParseResult } from './config';
import {
  buildConfig,
  CONFIG_APP,
  CONFIG_VERSION,
  configFileName,
  EMPTY_STORED_TEXT,
  parseConfig,
} from './config';

const NOW = new Date(2026, 11, 17, 12, 0, 0);
const KEYS = ['day-schedule', 'todo-list'];
const SCHEDULE = '[{"icon":"🌅","title":"встать","time":"09:00"},{"icon":"","title":"горшок","time":"09:15"}]';
const SCHEDULE_RECORDS = [
  { icon: '🌅', title: 'встать', time: '09:00' },
  { icon: '', title: 'горшок', time: '09:15' },
];
const TODOS = '[{"check":false,"title":"Купить молоко","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""}]';
const TODOS_RECORDS = [{ check: false, title: 'Купить молоко', dateStart: '2026-12-15T09:00:00.000Z', dateEnd: '' }];
const LEGACY_SCHEDULE = '🌅 09:00 встать\n🚽 09:15 горшок';

/** Значения успешного разбора; тест падает, если файл не разобрался. */
function valuesOf(result: ConfigParseResult): ReadonlyMap<string, string> {
  if (!result.ok) {
    throw new Error(`файл не разобрался: ${result.reason}`);
  }
  return result.values;
}

describe('buildConfig', () => {
  it('writes app, version, savedAt and data with the stored JSON parsed into arrays', () => {
    const text = buildConfig(new Map([['day-schedule', SCHEDULE], ['todo-list', TODOS]]), NOW);

    expect(JSON.parse(text)).toEqual({
      app: CONFIG_APP,
      version: CONFIG_VERSION,
      savedAt: NOW.toISOString(),
      data: { 'day-schedule': SCHEDULE_RECORDS, 'todo-list': TODOS_RECORDS },
    });
  });

  it('keeps a non-JSON value as text and writes null for a key with nothing stored', () => {
    const text = buildConfig(new Map([['day-schedule', LEGACY_SCHEDULE], ['todo-list', null]]), NOW);

    expect(JSON.parse(text)).toMatchObject({
      data: { 'day-schedule': LEGACY_SCHEDULE, 'todo-list': null },
    });
  });

  it('keeps stored JSON that is not an array or object as text, quotes included', () => {
    const text = buildConfig(new Map([['day-schedule', '"строка"'], ['todo-list', '123']]), NOW);

    expect(JSON.parse(text)).toMatchObject({ data: { 'day-schedule': '"строка"', 'todo-list': '123' } });
  });

  it('is pretty-printed with two-space indentation and ends with a newline', () => {
    const text = buildConfig(new Map([['day-schedule', '[]'], ['todo-list', '[]']]), NOW);

    expect(text).toBe(
      `{\n  "app": "home-flow",\n  "version": 1,\n  "savedAt": "${NOW.toISOString()}",\n  "data": {\n    "day-schedule": [],\n    "todo-list": []\n  }\n}\n`,
    );
  });

  it('writes data keys in the order of the map', () => {
    const text = buildConfig(new Map([['todo-list', '[]'], ['day-schedule', '[]']]), NOW);

    expect(text.indexOf('"todo-list"')).toBeLessThan(text.indexOf('"day-schedule"'));
  });
});

describe('parseConfig', () => {
  it('returns arrays and objects as JSON text and strings as is', () => {
    const text = JSON.stringify({
      app: 'home-flow',
      version: 1,
      data: { 'day-schedule': SCHEDULE_RECORDS, 'todo-list': '[]', 'extra': { nested: true } },
    });

    const values = valuesOf(parseConfig(text, [...KEYS, 'extra']));

    expect([...values.keys()]).toEqual(['day-schedule', 'todo-list', 'extra']);
    expect(values.get('day-schedule')).toBe(SCHEDULE);
    expect(values.get('todo-list')).toBe('[]');
    expect(values.get('extra')).toBe('{"nested":true}');
  });

  it('a key missing or null in the file becomes an empty string; keys outside the list are ignored', () => {
    const text = JSON.stringify({ app: 'home-flow', data: { 'day-schedule': SCHEDULE_RECORDS, 'todo-list': null, 'other': [] } });

    const values = valuesOf(parseConfig(text, KEYS));

    expect(values.size).toBe(2);
    expect(values.get('day-schedule')).toBe(SCHEDULE);
    expect(values.get('todo-list')).toBe(EMPTY_STORED_TEXT);
    expect(values.has('other')).toBe(false);
  });

  it('accepts a file without a version', () => {
    const values = valuesOf(parseConfig('{"app":"home-flow","data":{}}', KEYS));
    expect(values.get('day-schedule')).toBe(EMPTY_STORED_TEXT);
  });

  it('returns format for something that is not a config of this application', () => {
    const bad = [
      '',
      'not json',
      '[]',
      'null',
      '"home-flow"',
      JSON.stringify({ data: {} }),
      JSON.stringify({ app: 'other-app', data: {} }),
      JSON.stringify({ app: 'home-flow' }),
      JSON.stringify({ app: 'home-flow', data: [] }),
      JSON.stringify({ app: 'home-flow', data: null }),
      JSON.stringify({ app: 'home-flow', version: 2, data: {} }),
      JSON.stringify({ app: 'home-flow', version: '1', data: {} }),
    ];

    for (const text of bad) {
      expect(parseConfig(text, KEYS)).toEqual({ ok: false, reason: 'format' });
    }
  });

  it('returns value with the key when a known key holds a number or a boolean', () => {
    expect(parseConfig('{"app":"home-flow","data":{"day-schedule":5}}', KEYS)).toEqual({
      ok: false,
      reason: 'value',
      key: 'day-schedule',
    });
    expect(parseConfig('{"app":"home-flow","data":{"todo-list":false}}', KEYS)).toEqual({
      ok: false,
      reason: 'value',
      key: 'todo-list',
    });
  });

  it('the first key with a bad value is reported', () => {
    expect(parseConfig('{"app":"home-flow","data":{"day-schedule":true,"todo-list":0}}', KEYS)).toEqual({
      ok: false,
      reason: 'value',
      key: 'day-schedule',
    });
  });

  it('round-trips through buildConfig: JSON values come back as the same text', () => {
    const stored = new Map([['day-schedule', SCHEDULE], ['todo-list', TODOS]]);

    const values = valuesOf(parseConfig(buildConfig(stored, NOW), KEYS));

    expect(values.get('day-schedule')).toBe(SCHEDULE);
    expect(values.get('todo-list')).toBe(TODOS);
  });

  it('round-trips a legacy text unchanged, and a key with nothing stored is erased', () => {
    const stored = new Map([['day-schedule', LEGACY_SCHEDULE], ['todo-list', null]]);

    const values = valuesOf(parseConfig(buildConfig(stored, NOW), KEYS));

    expect(values.get('day-schedule')).toBe(LEGACY_SCHEDULE);
    expect(values.get('todo-list')).toBe(EMPTY_STORED_TEXT);
  });
});

describe('configFileName', () => {
  it('uses the local date with zero-padded month and day', () => {
    expect(configFileName(NOW)).toBe('home-flow-2026-12-17.json');
    expect(configFileName(new Date(2026, 0, 5, 23, 59))).toBe('home-flow-2026-01-05.json');
  });
});
