import { describe, expect, it } from 'vitest';
import type { ConfigParseResult } from './config';
import {
  buildConfig,
  buildConfigObject,
  CONFIG_APP,
  CONFIG_VERSION,
  configFileName,
  configValuesEqual,
  EMPTY_STORED_TEXT,
  parseConfig,
  readConfigValues,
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

describe('buildConfigObject', () => {
  it('returns the same data as the file text, as an object', () => {
    const stored = new Map<string, string | null>([
      ['day-schedule', SCHEDULE],
      ['todo-list', null],
      ['daily-list', '[]'],
      ['shopping-list', LEGACY_SCHEDULE],
    ]);

    expect(buildConfigObject(stored, NOW)).toEqual({
      app: CONFIG_APP,
      version: CONFIG_VERSION,
      savedAt: NOW.toISOString(),
      data: { 'day-schedule': SCHEDULE_RECORDS, 'todo-list': null, 'daily-list': [], 'shopping-list': LEGACY_SCHEDULE },
    });
  });

  it('keeps the key order of the map', () => {
    const config = buildConfigObject(new Map([['todo-list', '[]'], ['day-schedule', '[]']]), NOW);

    expect(Object.keys(config.data)).toEqual(['todo-list', 'day-schedule']);
  });

  it('buildConfig writes exactly this object with two-space indentation and a newline', () => {
    const stored = new Map<string, string | null>([['day-schedule', SCHEDULE], ['todo-list', TODOS]]);

    expect(buildConfig(stored, NOW)).toBe(`${JSON.stringify(buildConfigObject(stored, NOW), null, 2)}\n`);
  });
});

describe('readConfigValues', () => {
  it('reads an already parsed object the same way parseConfig reads text', () => {
    const root = JSON.parse(`{"app":"home-flow","version":1,"data":{"day-schedule":${SCHEDULE},"todo-list":"текст"}}`) as unknown;

    const values = valuesOf(readConfigValues(root, KEYS));

    expect(values.get('day-schedule')).toBe(SCHEDULE);
    expect(values.get('todo-list')).toBe('текст');
  });

  it('returns format for anything that is not the config of this application', () => {
    const bad: unknown[] = [
      null,
      undefined,
      'home-flow',
      42,
      [],
      { data: {} },
      { app: 'other-app', data: {} },
      { app: 'home-flow' },
      { app: 'home-flow', data: [] },
      { app: 'home-flow', data: null },
      { app: 'home-flow', version: 2, data: {} },
      { app: 'home-flow', version: '1', data: {} },
    ];

    for (const root of bad) {
      expect(readConfigValues(root, KEYS)).toEqual({ ok: false, reason: 'format' });
    }
  });

  it('returns value with the key when a known key holds a number', () => {
    expect(readConfigValues({ app: 'home-flow', data: { 'todo-list': 5 } }, KEYS)).toEqual({
      ok: false,
      reason: 'value',
      key: 'todo-list',
    });
  });

  it('parseConfig is JSON.parse followed by readConfigValues', () => {
    const root = { app: 'home-flow', data: { 'day-schedule': SCHEDULE_RECORDS } };

    expect(parseConfig(JSON.stringify(root), KEYS)).toEqual(readConfigValues(root, KEYS));
  });
});

describe('configValuesEqual', () => {
  it('the same text is equal', () => {
    expect(configValuesEqual(SCHEDULE, SCHEDULE)).toBe(true);
    expect(configValuesEqual('', '')).toBe(true);
  });

  it('JSON with another key order is equal: the cloud database stores JSON with its own key order', () => {
    const local = '[{"icon":"🌅","title":"встать","time":"09:00"},{"icon":"","title":"горшок","time":"09:15"}]';
    const cloud = '[{"time":"09:00","title":"встать","icon":"🌅"},{"time":"09:15","title":"горшок","icon":""}]';

    expect(local).not.toBe(cloud);
    expect(configValuesEqual(local, cloud)).toBe(true);
  });

  it('nested objects ignore key order too', () => {
    expect(configValuesEqual('{"a":{"x":1,"y":2},"b":3}', '{"b":3,"a":{"y":2,"x":1}}')).toBe(true);
  });

  it('another order of array elements or other values is not equal', () => {
    expect(configValuesEqual('[1,2]', '[2,1]')).toBe(false);
    expect(configValuesEqual('[1,2]', '[1,2,3]')).toBe(false);
    expect(configValuesEqual('{"a":1}', '{"a":2}')).toBe(false);
    expect(configValuesEqual('{"a":1}', '{"a":1,"b":null}')).toBe(false);
  });

  it('the same number written differently is equal', () => {
    expect(configValuesEqual('[{"count":1}]', '[{"count":1.0}]')).toBe(true);
  });

  it('text that is not JSON is compared as text', () => {
    expect(configValuesEqual(LEGACY_SCHEDULE, LEGACY_SCHEDULE)).toBe(true);
    expect(configValuesEqual('а б', 'а  б')).toBe(false);
    expect(configValuesEqual('"строка"', 'строка')).toBe(false);
  });
});

describe('configFileName', () => {
  it('uses the local date with zero-padded month and day', () => {
    expect(configFileName(NOW)).toBe('home-flow-2026-12-17.json');
    expect(configFileName(new Date(2026, 0, 5, 23, 59))).toBe('home-flow-2026-01-05.json');
  });
});
