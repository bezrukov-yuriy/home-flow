import { describe, expect, it } from 'vitest';
import type { SyncAction } from './cloudSync';
import {
  configValuesMatch,
  isConfigEmpty,
  isStoredValueEmpty,
  resolveSyncConflict,
  syncErrorMessage,
  syncStatusLabel,
} from './cloudSync';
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
