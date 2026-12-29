/**
 * Облачная синхронизация: выбор между данными браузера и данными облака, подписи статусов.
 * Чистая логика без DOM, хранилища и сети.
 */
import { configValuesEqual, EMPTY_STORED_TEXT } from './config';
import { diffSections } from './dataOverview';
import type { ConfigSection, SectionDifference } from './dataOverview';
import { formatAgo } from './format';
import { NOT_API_RESPONSE_MESSAGE, serviceErrorMessage } from './serviceError';
import { NOT_API_RESPONSE_CODE } from './types';
import type { ServiceError, SyncStatus } from './types';

/** Что делает приложение после входа, сравнив данные браузера с облачными. */
export type SyncAction =
  /** Данные совпадают или отсутствуют с обеих сторон. */
  | 'none'
  /** В браузере пусто: облачная конфигурация записывается в хранилище. */
  | 'download'
  /** В облаке пусто: данные браузера становятся облачной конфигурацией. */
  | 'upload'
  /** Обе стороны содержат разные данные: решает пользователь. */
  | 'ask';

/** Значение ключа, означающее «здесь ничего нет»: пустой текст (в том числе null) или пустой массив. */
export function isStoredValueEmpty(text: string | null): boolean {
  const value = (text ?? '').trim();
  return value === '' || value === '[]';
}

/** Значение ключа в одном виде: пустое — пустой строкой, прочее — как есть. */
function normalize(text: string | null): string {
  const value = text ?? EMPTY_STORED_TEXT;
  return isStoredValueEmpty(value) ? EMPTY_STORED_TEXT : value;
}

/** true, если по каждому ключу из keys ничего не сохранено. */
export function isConfigEmpty(values: ReadonlyMap<string, string | null>, keys: readonly string[]): boolean {
  return keys.every((key) => isStoredValueEmpty(values.get(key) ?? null));
}

/**
 * true, если по всем ключам из keys значения совпадают — с точностью до порядка ключей
 * внутри JSON и до формы пустого значения (пустой текст или пустой массив).
 * Ключи вне keys не сравниваются.
 */
export function configValuesMatch(
  keys: readonly string[],
  a: ReadonlyMap<string, string | null>,
  b: ReadonlyMap<string, string | null>,
): boolean {
  return keys.every((key) => {
    const left = normalize(a.get(key) ?? null);
    const right = normalize(b.get(key) ?? null);
    return (left === EMPTY_STORED_TEXT && right === EMPTY_STORED_TEXT) || configValuesEqual(left, right);
  });
}

/**
 * Решает, что делать с данными после входа.
 *
 * local — значения хранилища браузера по ключам (null — хранилище недоступно: сравнивать нечего,
 * ничего не меняется); cloud — значения облачной конфигурации (null — записи в облаке ещё нет).
 *
 * Правило одно: данные не теряются. Пустая сторона заполняется данными непустой; если данные
 * есть с обеих сторон и они различаются, выбирает пользователь.
 */
export function resolveSyncConflict(
  keys: readonly string[],
  local: ReadonlyMap<string, string | null> | null,
  cloud: ReadonlyMap<string, string> | null,
): SyncAction {
  if (local === null) {
    return 'none';
  }
  if (cloud === null) {
    return isConfigEmpty(local, keys) ? 'none' : 'upload';
  }
  if (configValuesMatch(keys, local, cloud)) {
    return 'none';
  }
  if (isConfigEmpty(local, keys)) {
    return 'download';
  }
  if (isConfigEmpty(cloud, keys)) {
    return 'upload';
  }
  return 'ask';
}

/**
 * След прошлой сверки: с какой версией облака данные браузера совпадали в последний раз.
 * По нему расхождение решается без вопроса пользователю: облако с тех пор не менялось —
 * изменились только данные браузера, они и уходят в облако; не менялись данные браузера —
 * изменилось только облако, оно и загружается. Изменились обе стороны — решает пользователь.
 */
export interface SyncAnchor {
  /** Пользователь, с чьим облаком сверялись данные: след другого пользователя не подходит. */
  readonly userId: string;
  /** Момент сохранения облачной конфигурации (`updatedAt` сервера, ISO-строка), с которым данные сверены. */
  readonly cloudUpdatedAt: string;
  /** Значения данных браузера по ключам конфигурации на момент сверки — менялись ли они с тех пор. */
  readonly values: ReadonlyMap<string, string>;
}

/**
 * Читает след сверки из текста хранилища. Не объект, поле не того типа или values не объект —
 * null (сверки не было); внутри values остаются только строковые значения.
 */
export function parseSyncAnchor(text: string | null): SyncAnchor | null {
  if (!text) {
    return null;
  }
  let root: unknown;
  try {
    root = JSON.parse(text);
  }
  catch {
    return null;
  }
  if (typeof root !== 'object' || root === null || Array.isArray(root)) {
    return null;
  }
  const record = root as Record<string, unknown>;
  const userId = record['userId'];
  const cloudUpdatedAt = record['cloudUpdatedAt'];
  const rawValues = record['values'];
  if (typeof userId !== 'string' || typeof cloudUpdatedAt !== 'string' || !isRecord(rawValues)) {
    return null;
  }
  const values = new Map<string, string>();
  for (const [key, value] of Object.entries(rawValues)) {
    if (typeof value === 'string') {
      values.set(key, value);
    }
  }
  return { userId, cloudUpdatedAt, values };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Текст хранилища для следа сверки — то, что читает parseSyncAnchor. */
export function serializeSyncAnchor(anchor: SyncAnchor): string {
  return JSON.stringify({
    userId: anchor.userId,
    cloudUpdatedAt: anchor.cloudUpdatedAt,
    values: Object.fromEntries(anchor.values),
  });
}

/** Один и тот же момент времени: строкой или с точностью до миллисекунды. */
function sameTimestamp(a: string, b: string): boolean {
  if (a === b) {
    return true;
  }
  const left = parseTimestamp(a);
  const right = parseTimestamp(b);
  return left !== null && left === right;
}

/**
 * Решает расхождение данных браузера и облака по следу прошлой сверки — без вопроса пользователю.
 * Вызывается только тогда, когда данные различаются (resolveSyncConflict → ask).
 *
 * 'upload' — облако с прошлой сверки не менялось (та же версия cloudUpdatedAt): новее данные
 * браузера, они и сохраняются в облако. 'download' — данные браузера с прошлой сверки не менялись
 * (совпадают со следом по смыслу): новее облако, оно и загружается. null — изменились обе стороны
 * или у облака нет версии: решает пользователь.
 */
export function resolveSyncByAnchor(
  keys: readonly string[],
  local: ReadonlyMap<string, string | null>,
  anchor: SyncAnchor,
  cloudUpdatedAt: string | null,
): 'upload' | 'download' | null {
  if (cloudUpdatedAt !== null && sameTimestamp(anchor.cloudUpdatedAt, cloudUpdatedAt)) {
    return 'upload';
  }
  if (configValuesMatch(keys, local, anchor.values)) {
    return 'download';
  }
  return null;
}

/** Подпись статуса синхронизации для индикатора аккаунта. */
export function syncStatusLabel(status: SyncStatus): string {
  switch (status) {
    case 'idle':
      return 'Синхронизация включена';
    case 'syncing':
      // Данные читаются из облака или сохраняются в него — направление не подчёркивается.
      return 'Синхронизация…';
    case 'synced':
      return 'Сохранено в облако';
    case 'error':
      return 'Ошибка синхронизации';
    case 'offline':
      return 'Нет сети: изменения сохранены в браузере';
  }
}

/** Текст ошибки синхронизации: нет сети, туннель требует подтверждения или общий сбой. */
export function syncErrorMessage(error: ServiceError): string {
  if (error.code === NOT_API_RESPONSE_CODE) {
    return NOT_API_RESPONSE_MESSAGE;
  }
  return serviceErrorMessage(error, syncStatusLabel('error'));
}

/** Извещение «база данных недоступна»: при открытии страницы без сервера и при неудачном сохранении. */
export const SERVER_UNAVAILABLE_MESSAGE =
  'База данных недоступна: сервер не отвечает. Изменения сохранены в браузере и будут синхронизированы позже.';

/** Разница меньше минуты: данные изменены «почти одновременно» — более свежая сторона не выделяется. */
export const SYNC_SAME_TIME_MS = 60_000;

/** Что показать о конфликте: когда изменены данные браузера и облака, какая сторона свежее и что именно отличается. */
export interface SyncConflictInfo {
  /** Когда данные браузера изменены в последний раз (мс) или null — неизвестно. */
  readonly localModifiedAt: number | null;
  /** Когда облачная конфигурация сохранена на сервере в последний раз (мс) или null — неизвестно. */
  readonly cloudModifiedAt: number | null;
  /** Сторона, изменённая позже: 'local' или 'cloud'; null — время неизвестно или изменились почти одновременно. */
  readonly newer: 'local' | 'cloud' | null;
  /** Готовая строка о времени изменения данных браузера: «Изменены 5 минут назад» или «Время изменения неизвестно». */
  readonly localTime: string;
  /** То же для облака. */
  readonly cloudTime: string;
  /**
   * Отличия по разделам — только те, значения которых различаются по смыслу (`changed`),
   * в порядке sections; равные разделы в описание не попадают — окну сравнения их показывать нечего.
   */
  readonly sections: readonly SectionDifference[];
}

/** ISO-строка сервера → миллисекунды или null (пусто, не строка, не дата). */
export function parseTimestamp(text: string | null | undefined): number | null {
  if (!text || typeof text !== 'string') {
    return null;
  }
  const ts = Date.parse(text);
  return Number.isFinite(ts) ? ts : null;
}

/**
 * Формирует описание конфликта синхронизации: время изменения каждой стороны,
 * какая сторона свежее, и различия по разделам — только отличающиеся разделы:
 * вопрос задан потому, что данные различаются, и окно показывает, где именно.
 */
export function describeSyncConflict(
  _keys: readonly string[],
  sections: readonly ConfigSection[],
  local: ReadonlyMap<string, string | null>,
  cloud: ReadonlyMap<string, string>,
  localModifiedAt: number | null,
  cloudUpdatedAt: string | null,
  now: Date,
): SyncConflictInfo {
  const cloudModifiedAt = parseTimestamp(cloudUpdatedAt);

  let newer: 'local' | 'cloud' | null = null;
  if (localModifiedAt !== null && cloudModifiedAt !== null) {
    const diff = Math.abs(localModifiedAt - cloudModifiedAt);
    if (diff >= SYNC_SAME_TIME_MS) {
      newer = localModifiedAt > cloudModifiedAt ? 'local' : 'cloud';
    }
  }

  const localTime = localModifiedAt === null
    ? 'Время изменения неизвестно'
    : `Изменены ${formatAgo(now, new Date(localModifiedAt))}`;

  const cloudTime = cloudModifiedAt === null
    ? 'Время изменения неизвестно'
    : `Изменены ${formatAgo(now, new Date(cloudModifiedAt))}`;

  const sectionDiffs = diffSections(sections, local, cloud).filter((diff) => diff.changed);

  return {
    localModifiedAt,
    cloudModifiedAt,
    newer,
    localTime,
    cloudTime,
    sections: sectionDiffs,
  };
}
