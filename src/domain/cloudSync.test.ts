import { describe, expect, it } from 'vitest';
import type { SyncAction, SyncAnchor } from './cloudSync';
import {
  configValuesMatch,
  describeSyncConflict,
  isConfigEmpty,
  isStoredValueEmpty,
  parseSyncAnchor,
  parseTimestamp,
  resolveSyncByAnchor,
  resolveSyncConflict,
  serializeSyncAnchor,
  syncErrorMessage,
  syncStatusLabel,
} from './cloudSync';
import type { ConfigSection } from './dataOverview';
import { NOT_API_RESPONSE_MESSAGE } from './serviceError';
import { NO_NETWORK_MESSAGE } from './serviceError';
import type { SyncStatus } from './types';

const KEYS = ['day-schedule', 'todo-list'];
const SCHEDULE = '[{"icon":"🌅","title":"встать","time":"09:00"}]';
const OTHER_SCHEDULE = '[{"icon":"🚿","title":"душ","time":"08:00"}]';
const TODOS = '[{"check":false,"title":"Купить молоко","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""}]';

/** Снимок хранилища: по ключу текст или null. */
function local(...pairs: readonly (readonly [string, string | null])[]): Map<string, string | null> {
  return new Map(pairs);
}

/** Значения облачной конфигурации: по каждому ключу текст. */
function cloud(...pairs: readonly (readonly [string, string])[]): Map<string, string> {
  return new Map(pairs);
}

const SECTIONS: ConfigSection[] = [
  { key: 'day-schedule', label: 'Расписание' },
  { key: 'todo-list', label: 'Задачи' },
];

describe('isStoredValueEmpty', () => {
  it('empty text, spaces, null and an empty array mean nothing stored', () => {
    for (const text of ['', '  ', '\n', null, '[]', ' [] ']) {
      expect(isStoredValueEmpty(text), String(text)).toBe(true);
    }
  });

  it('records, an object and any text are data', () => {
    for (const text of [SCHEDULE, '{}', '[""]', 'а б', '"x"']) {
      expect(isStoredValueEmpty(text), text).toBe(false);
    }
  });
});

describe('isConfigEmpty', () => {
  it('true when nothing is stored under any key, including missing keys', () => {
    expect(isConfigEmpty(local(['day-schedule', '[]'], ['todo-list', null]), KEYS)).toBe(true);
    expect(isConfigEmpty(new Map(), KEYS)).toBe(true);
  });

  it('false when at least one key holds data; keys outside the list do not count', () => {
    expect(isConfigEmpty(local(['day-schedule', '[]'], ['todo-list', TODOS]), KEYS)).toBe(false);
    expect(isConfigEmpty(local(['active-tab', 'todo'], ['todo-list', '']), ['day-schedule', ''])).toBe(true);
  });
});

describe('configValuesMatch', () => {
  it('the same values match', () => {
    expect(configValuesMatch(KEYS, local(['day-schedule', SCHEDULE]), cloud(['day-schedule', SCHEDULE]))).toBe(true);
  });

  it('JSON matches regardless of key order inside it', () => {
    const reordered = '[{"time":"09:00","icon":"🌅","title":"встать"}]';

    expect(configValuesMatch(KEYS, local(['day-schedule', SCHEDULE]), cloud(['day-schedule', reordered]))).toBe(true);
  });

  it('an empty value matches any other empty value: empty text, null or an empty array', () => {
    expect(configValuesMatch(KEYS, local(['day-schedule', null], ['todo-list', '[]']), cloud(['day-schedule', ''], ['todo-list', '[]']))).toBe(
      true,
    );
    expect(configValuesMatch(KEYS, local(['day-schedule', '[]']), cloud(['day-schedule', '']))).toBe(true);
  });

  it('different values do not match', () => {
    expect(configValuesMatch(KEYS, local(['day-schedule', SCHEDULE]), cloud(['day-schedule', OTHER_SCHEDULE]))).toBe(false);
    expect(configValuesMatch(KEYS, local(['day-schedule', SCHEDULE]), cloud(['day-schedule', '']))).toBe(false);
  });

  it('only the listed keys are compared', () => {
    const a = local(['day-schedule', SCHEDULE], ['active-tab', 'todo']);
    const b = local(['day-schedule', SCHEDULE], ['active-tab', 'shopping']);

    expect(configValuesMatch(KEYS, a, b)).toBe(true);
    expect(configValuesMatch(['day-schedule', 'active-tab'], a, b)).toBe(false);
  });
});

describe('resolveSyncConflict', () => {
  const empty = local(['day-schedule', '[]'], ['todo-list', null]);
  const data = local(['day-schedule', SCHEDULE], ['todo-list', TODOS]);
  const otherData = cloud(['day-schedule', OTHER_SCHEDULE], ['todo-list', '[]']);
  const sameData = cloud(['day-schedule', '[{"time":"09:00","icon":"🌅","title":"встать"}]'], ['todo-list', TODOS]);

  const cases: readonly (readonly [string, SyncAction, Map<string, string | null> | null, Map<string, string> | null])[] = [
    ['unavailable storage → nothing changes, whatever the cloud holds', 'none', null, otherData],
    ['no cloud record and empty browser → nothing', 'none', empty, null],
    ['no cloud record and browser data → browser data goes to the cloud', 'upload', data, null],
    ['cloud record without data and empty browser → nothing', 'none', empty, cloud(['day-schedule', ''], ['todo-list', '[]'])],
    ['same data, even with another key order in JSON → nothing', 'none', data, sameData],
    ['empty browser and cloud data → cloud data goes to the browser', 'download', empty, otherData],
    ['empty cloud record and browser data → browser data goes to the cloud', 'upload', data, cloud(['day-schedule', ''], ['todo-list', ''])],
    ['different data on both sides → the user decides', 'ask', data, otherData],
  ];

  it.each(cases)('%s', (_name, expected, localValues, cloudValues) => {
    expect(resolveSyncConflict(KEYS, localValues, cloudValues)).toBe(expected);
  });
});

describe('syncStatusLabel', () => {
  it('every status has its own non-empty label', () => {
    const statuses: readonly SyncStatus[] = ['idle', 'syncing', 'synced', 'error', 'offline'];
    const labels = statuses.map((status) => syncStatusLabel(status));

    expect(labels.every((label) => label.length > 0)).toBe(true);
    expect(new Set(labels).size).toBe(statuses.length);
  });

  it('the labels are the ones the indicator shows', () => {
    expect(syncStatusLabel('syncing')).toBe('Синхронизация…');
    expect(syncStatusLabel('synced')).toBe('Сохранено в облако');
    expect(syncStatusLabel('error')).toBe('Ошибка синхронизации');
    expect(syncStatusLabel('offline')).toBe('Нет сети: изменения сохранены в браузере');
  });
});

describe('syncErrorMessage', () => {
  it('no network → the common no-network text', () => {
    expect(syncErrorMessage({ code: null, message: 'Failed to fetch', network: true })).toBe(NO_NETWORK_MESSAGE);
  });

  it('not_api_response code → the tunnel confirmation message', () => {
    expect(syncErrorMessage({ code: 'not_api_response', message: null, network: false })).toBe(NOT_API_RESPONSE_MESSAGE);
  });

  it('any other failure → the generic sync error, the server text is not shown', () => {
    expect(syncErrorMessage({ code: '42501', message: 'permission denied for table user_configs', network: false })).toBe(
      syncStatusLabel('error'),
    );
  });
});

describe('parseTimestamp', () => {
  it('parses valid ISO string to milliseconds', () => {
    const result = parseTimestamp('2026-12-15T14:30:00.000Z');
    expect(result).toBe(Date.parse('2026-12-15T14:30:00.000Z'));
  });

  it('returns null for null', () => {
    expect(parseTimestamp(null)).toBeNull();
  });

  it('returns null for undefined', () => {
    expect(parseTimestamp(undefined)).toBeNull();
  });

  it('returns null for empty string', () => {
    expect(parseTimestamp('')).toBeNull();
  });

  it('returns null for garbage', () => {
    expect(parseTimestamp('not a date')).toBeNull();
    expect(parseTimestamp('abc')).toBeNull();
  });
});

describe('describeSyncConflict', () => {
  function cloudMap(...pairs: readonly (readonly [string, string])[]): Map<string, string> {
    return new Map(pairs);
  }

  it('newer = local when local is later by >= 1 min', () => {
    const now = new Date(2026, 11, 15, 12, 10, 0);
    const localTs = now.getTime() - 5 * 60_000; // 5 min ago
    const cloudTs = now.getTime() - 10 * 60_000; // 10 min ago

    const info = describeSyncConflict(
      KEYS,
      SECTIONS,
      local(['day-schedule', SCHEDULE]),
      cloudMap(['day-schedule', SCHEDULE]),
      localTs,
      new Date(cloudTs).toISOString(),
      now,
    );

    expect(info.newer).toBe('local');
    expect(info.localModifiedAt).toBe(localTs);
    expect(info.cloudModifiedAt).toBe(cloudTs);
  });

  it('newer = cloud when cloud is later by >= 1 min', () => {
    const now = new Date(2026, 11, 15, 12, 10, 0);
    const localTs = now.getTime() - 10 * 60_000;
    const cloudTs = now.getTime() - 5 * 60_000;

    const info = describeSyncConflict(
      KEYS,
      SECTIONS,
      local(['day-schedule', SCHEDULE]),
      cloudMap(['day-schedule', SCHEDULE]),
      localTs,
      new Date(cloudTs).toISOString(),
      now,
    );

    expect(info.newer).toBe('cloud');
  });

  it('newer = null when either time is unknown', () => {
    const now = new Date(2026, 11, 15, 12, 10, 0);
    const localTs = now.getTime() - 5 * 60_000;

    const info1 = describeSyncConflict(KEYS, SECTIONS, local(), cloudMap(), localTs, null, now);
    expect(info1.newer).toBeNull();

    const info2 = describeSyncConflict(KEYS, SECTIONS, local(), cloudMap(), null, new Date(now.getTime() - 5_000).toISOString(), now);
    expect(info2.newer).toBeNull();
  });

  it('newer = null when difference is under a minute', () => {
    const now = new Date(2026, 11, 15, 12, 10, 0);
    const localTs = now.getTime() - 30_000;
    const cloudTs = now.getTime() - 50_000;

    const info = describeSyncConflict(
      KEYS,
      SECTIONS,
      local(),
      cloudMap(),
      localTs,
      new Date(cloudTs).toISOString(),
      now,
    );

    expect(info.newer).toBeNull();
  });

  it('localTime and cloudTime strings include formatAgo', () => {
    const now = new Date(2026, 11, 15, 12, 10, 0);
    const localTs = now.getTime() - 5 * 60_000;

    const info = describeSyncConflict(
      KEYS,
      SECTIONS,
      local(),
      cloudMap(),
      localTs,
      null,
      now,
    );

    expect(info.localTime).toContain('5 минут назад');
    expect(info.cloudTime).toBe('Время изменения неизвестно');
  });

  it('unknown time → "Время изменения неизвестно"', () => {
    const now = new Date(2026, 11, 15, 12, 10, 0);
    const info = describeSyncConflict(KEYS, SECTIONS, local(), cloudMap(), null, null, now);
    expect(info.localTime).toBe('Время изменения неизвестно');
    expect(info.cloudTime).toBe('Время изменения неизвестно');
  });

  it('sections hold only the sections that differ, in the order of sections', () => {
    const now = new Date(2026, 11, 15, 12, 10, 0);
    const info = describeSyncConflict(
      KEYS,
      SECTIONS,
      local(['day-schedule', SCHEDULE], ['todo-list', TODOS]),
      cloudMap(['day-schedule', SCHEDULE], ['todo-list', '[]']),
      now.getTime(),
      new Date(now.getTime()).toISOString(),
      now,
    );

    // Расписание совпадает — его в описании нет; задачи отличаются: в браузере есть данные, в облаке пусто.
    expect(info.sections.map((section) => section.key)).toEqual(['todo-list']);
    expect(info.sections[0]?.changed).toBe(true);
  });

  it('a section that differs only in form (empty text, null, empty array) is not a difference', () => {
    const now = new Date(2026, 11, 15, 12, 10, 0);
    const info = describeSyncConflict(
      KEYS,
      SECTIONS,
      local(['day-schedule', SCHEDULE], ['todo-list', null]),
      cloudMap(['day-schedule', SCHEDULE], ['todo-list', '[]']),
      null,
      null,
      now,
    );

    expect(info.sections).toEqual([]);
  });

  it('a section that differs only in record order or dates stays a difference', () => {
    const now = new Date(2026, 11, 15, 12, 10, 0);
    const todos = [
      { check: false, title: 'a', dateStart: '2026-12-15T09:00:00.000Z', dateEnd: '' },
      { check: false, title: 'b', dateStart: '2026-12-15T09:00:00.000Z', dateEnd: '' },
    ];
    const info = describeSyncConflict(
      KEYS,
      SECTIONS,
      local(['day-schedule', SCHEDULE], ['todo-list', JSON.stringify(todos)]),
      cloudMap(['day-schedule', SCHEDULE], ['todo-list', JSON.stringify([...todos].reverse())]),
      null,
      null,
      now,
    );

    expect(info.sections.map((section) => section.key)).toEqual(['todo-list']);
    expect(info.sections[0]?.localOnly).toEqual([]);
    expect(info.sections[0]?.cloudOnly).toEqual([]);
    expect(info.sections[0]?.changedItems).toEqual([]);
  });

  it('the order of differences follows sections, not which side changed', () => {
    const now = new Date(2026, 11, 15, 12, 10, 0);
    const sections: ConfigSection[] = [
      { key: 'day-schedule', label: 'Расписание' },
      { key: 'todo-list', label: 'Задачи' },
      { key: 'daily-list', label: 'Ежедневные задачи' },
    ];
    const info = describeSyncConflict(
      ['day-schedule', 'todo-list', 'daily-list'],
      sections,
      local(['day-schedule', SCHEDULE], ['todo-list', '[]'], ['daily-list', TODOS]),
      // Ежедневных задач в облаке нет вовсе — отсутствующий ключ читается как null.
      cloudMap(['day-schedule', OTHER_SCHEDULE], ['todo-list', '[]']),
      null,
      null,
      now,
    );

    expect(info.sections.map((section) => [section.key, section.label])).toEqual([
      ['day-schedule', 'Расписание'],
      ['daily-list', 'Ежедневные задачи'],
    ]);
  });
});

describe('serializeSyncAnchor / parseSyncAnchor round trip', () => {
  it('serializes and parses back to the same anchor', () => {
    const anchor = {
      userId: 'user-alice',
      cloudUpdatedAt: '2026-12-22T09:00:00.000Z',
      values: new Map<string, string>([
        ['day-schedule', '[{"icon":"🌅","title":"встать","time":"09:00"}]'],
        ['todo-list', '[{"check":false,"title":"Купить молоко"}]'],
      ]),
    };

    const text = serializeSyncAnchor(anchor);
    const parsed = parseSyncAnchor(text);

    expect(parsed).not.toBeNull();
    if (parsed) {
      expect({ userId: parsed.userId, cloudUpdatedAt: parsed.cloudUpdatedAt, values: Object.fromEntries(parsed.values) }).toEqual({
        userId: anchor.userId,
        cloudUpdatedAt: anchor.cloudUpdatedAt,
        values: Object.fromEntries(anchor.values),
      });
    }
  });
});

describe('parseSyncAnchor returns null for', () => {
  it('null', () => {
    expect(parseSyncAnchor(null)).toBeNull();
  });

  it('an empty string', () => {
    expect(parseSyncAnchor('')).toBeNull();
  });

  it('non-JSON text', () => {
    expect(parseSyncAnchor('not json')).toBeNull();
  });

  it('a JSON array', () => {
    expect(parseSyncAnchor('[]')).toBeNull();
    expect(parseSyncAnchor('[1,2]')).toBeNull();
  });

  it('a JSON string', () => {
    expect(parseSyncAnchor('"str"')).toBeNull();
  });

  it('an object without userId', () => {
    expect(parseSyncAnchor(JSON.stringify({ cloudUpdatedAt: 'v1', values: {} }))).toBeNull();
  });

  it('an object where userId is not a string', () => {
    expect(parseSyncAnchor(JSON.stringify({ userId: 123, cloudUpdatedAt: 'v1', values: {} }))).toBeNull();
    expect(parseSyncAnchor(JSON.stringify({ userId: null, cloudUpdatedAt: 'v1', values: {} }))).toBeNull();
  });

  it('an object where cloudUpdatedAt is not a string', () => {
    expect(parseSyncAnchor(JSON.stringify({ userId: 'u1', cloudUpdatedAt: 123, values: {} }))).toBeNull();
    expect(parseSyncAnchor(JSON.stringify({ userId: 'u1', cloudUpdatedAt: null, values: {} }))).toBeNull();
  });

  it('an object where values is not an object (array)', () => {
    expect(parseSyncAnchor(JSON.stringify({ userId: 'u1', cloudUpdatedAt: 'v1', values: [] }))).toBeNull();
  });

  it('an object where values is not an object (string)', () => {
    expect(parseSyncAnchor(JSON.stringify({ userId: 'u1', cloudUpdatedAt: 'v1', values: 'x' }))).toBeNull();
  });

  it('an object where values is missing', () => {
    expect(parseSyncAnchor(JSON.stringify({ userId: 'u1', cloudUpdatedAt: 'v1' }))).toBeNull();
  });
});

describe('parseSyncAnchor drops non-string values inside values', () => {
  it('keeps only string entries', () => {
    const text = JSON.stringify({
      userId: 'u1',
      cloudUpdatedAt: 'v1',
      values: { a: 'x', b: 5, c: true, d: null, e: 'y' },
    });

    const anchor = parseSyncAnchor(text);

    expect(anchor).not.toBeNull();
    if (anchor) {
      expect(Object.fromEntries(anchor.values)).toEqual({ a: 'x', e: 'y' });
    }
  });
});

describe('resolveSyncByAnchor', () => {
  const KEYS = ['day-schedule', 'todo-list'];
  const LOCAL = new Map<string, string | null>([
    ['day-schedule', '[{"icon":"🌅","title":"встать","time":"09:00"}]'],
    ['todo-list', '[{"check":false,"title":"Купить молоко"}]'],
  ]);
  /** Те же данные текстом — так след хранит значения (без null). */
  const ANCHOR = new Map<string, string>([
    ['day-schedule', '[{"icon":"🌅","title":"встать","time":"09:00"}]'],
    ['todo-list', '[{"check":false,"title":"Купить молоко"}]'],
  ]);

  function makeAnchor(updatedAt: string, local: ReadonlyMap<string, string> = ANCHOR): SyncAnchor {
    return {
      userId: 'user-alice',
      cloudUpdatedAt: updatedAt,
      values: local,
    };
  }

  it('cloud version matches anchor → upload, even when local differs from anchor', () => {
    const anchor = makeAnchor('v1');
    const differentLocal = new Map<string, string | null>([
      ['day-schedule', '[{"icon":"🚿","title":"душ","time":"08:00"}]'],
      ['todo-list', '[{"check":false,"title":"Полить цветы"}]'],
    ]);

    expect(resolveSyncByAnchor(KEYS, differentLocal, anchor, 'v1')).toBe('upload');
  });

  it('same moment in another format → upload', () => {
    const anchor = makeAnchor('2026-12-22T09:00:00.000Z');

    expect(resolveSyncByAnchor(KEYS, LOCAL, anchor, '2026-12-22T12:00:00+03:00')).toBe('upload');
  });

  it('different cloud version but local matches anchor by sense → download', () => {
    const anchor = makeAnchor('v1');

    // JSON with reordered keys matches by sense
    const reorderedSchedule = '[{"time":"09:00","icon":"🌅","title":"встать"}]';
    const sameLocal = new Map<string, string | null>([
      ['day-schedule', reorderedSchedule],
      ['todo-list', '[{"check":false,"title":"Купить молоко"}]'],
    ]);

    expect(resolveSyncByAnchor(KEYS, sameLocal, anchor, 'v2')).toBe('download');
  });

  it('empty text vs empty array for one key still matches by sense → download', () => {
    const anchorValues = new Map<string, string>([
      ['day-schedule', '[{"icon":"🌅","title":"встать","time":"09:00"}]'],
      ['todo-list', '[]'],
    ]);
    const anchor = makeAnchor('v1', anchorValues);
    const emptyLocal = new Map<string, string | null>([
      ['day-schedule', '[{"icon":"🌅","title":"встать","time":"09:00"}]'],
      ['todo-list', ''],
    ]);

    expect(resolveSyncByAnchor(KEYS, emptyLocal, anchor, 'v2')).toBe('download');
  });

  it('different cloud version and local differs → null', () => {
    const anchor = makeAnchor('v1');
    const differentLocal = new Map<string, string | null>([
      ['day-schedule', '[{"icon":"🚿","title":"душ","time":"08:00"}]'],
      ['todo-list', '[{"check":false,"title":"Полить цветы"}]'],
    ]);

    expect(resolveSyncByAnchor(KEYS, differentLocal, anchor, 'v2')).toBeNull();
  });

  it('cloudUpdatedAt === null: unchanged local → download', () => {
    const anchor = makeAnchor('v1');

    expect(resolveSyncByAnchor(KEYS, LOCAL, anchor, null)).toBe('download');
  });

  it('cloudUpdatedAt === null: changed local → null, never upload', () => {
    const anchor = makeAnchor('v1');
    const differentLocal = new Map<string, string | null>([
      ['day-schedule', '[{"icon":"🚿","title":"душ","time":"08:00"}]'],
      ['todo-list', '[{"check":false,"title":"Полить цветы"}]'],
    ]);

    expect(resolveSyncByAnchor(KEYS, differentLocal, anchor, null)).toBeNull();
  });
});

describe('describeSyncConflict passes tasks for a task section', () => {
  it('a section with tasks flag shows tasks pairs', () => {
    const now = new Date(2026, 11, 15, 12, 10, 0);
    const sections: ConfigSection[] = [
      { key: 'day-schedule', label: 'Расписание' },
      { key: 'todo-list', label: 'Задачи', tasks: true },
    ];
    const localTodo = '[{"check":false,"title":"Купить молоко","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""}]';
    const cloudTodo = '[{"check":true,"title":"Купить молоко","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":"2026-12-15T10:00:00.000Z"}]';

    const info = describeSyncConflict(
      ['day-schedule', 'todo-list'],
      sections,
      new Map([
        ['day-schedule', '[{"icon":"🌅","title":"встать","time":"09:00"}]'],
        ['todo-list', localTodo],
      ]),
      new Map([
        ['day-schedule', '[{"icon":"🌅","title":"встать","time":"09:00"}]'],
        ['todo-list', cloudTodo],
      ]),
      null,
      null,
      now,
    );

    // Расписание совпадает — в описании нет; задачи отличаются.
    expect(info.sections.map((s) => s.key)).toEqual(['todo-list']);
    const todoDiff = info.sections[0];
    expect(todoDiff).not.toBeUndefined();
    if (todoDiff !== undefined) {
      expect('tasks' in todoDiff).toBe(true);
      expect(todoDiff.tasks).toEqual([
        { title: 'Купить молоко', local: { done: false }, cloud: { done: true } },
      ]);
    }
  });

  it('a section without tasks flag does not have tasks in the diff', () => {
    const now = new Date(2026, 11, 15, 12, 10, 0);
    const sections: ConfigSection[] = [
      { key: 'day-schedule', label: 'Расписание' },
      { key: 'todo-list', label: 'Задачи' },
    ];

    const info = describeSyncConflict(
      ['day-schedule', 'todo-list'],
      sections,
      new Map([
        ['day-schedule', '[{"icon":"🌅","title":"встать","time":"09:00"}]'],
        ['todo-list', '[{"check":false,"title":"Купить молоко"}]'],
      ]),
      new Map([
        ['day-schedule', '[{"icon":"🌅","title":"встать","time":"09:00"}]'],
        ['todo-list', '[{"check":true,"title":"Купить молоко"}]'],
      ]),
      null,
      null,
      now,
    );

    expect(info.sections.length).toBeGreaterThan(0);
    const diff = info.sections[0];
    expect(diff).not.toBeUndefined();
    if (diff !== undefined) {
      expect('tasks' in diff).toBe(false);
    }
  });
});
