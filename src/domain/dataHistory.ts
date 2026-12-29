/** История снимков данных браузера: сохранение, поиск и очистка версий. */

import { configValuesMatch } from './cloudSync';

/** Срок версии: как давно были данные, к которым можно вернуться. */
export interface HistoryTier {
  readonly id: string;
  /** Подпись срока для показа: «10 минут назад». */
  readonly label: string;
  /** На сколько назад от текущего момента данные этой версии. */
  readonly offsetMs: number;
}

/** Пять сроков истории — от 10 минут до 3 дней. */
export const HISTORY_TIERS: readonly HistoryTier[] = [
  { id: '10m', label: '10 минут назад', offsetMs: 600_000 },
  { id: '1h', label: '1 час назад', offsetMs: 3_600_000 },
  { id: '6h', label: '6 часов назад', offsetMs: 21_600_000 },
  { id: '1d', label: '1 день назад', offsetMs: 86_400_000 },
  { id: '3d', label: '3 дня назад', offsetMs: 259_200_000 },
];

/** Минимальный промежуток между соседними снимками: более частые изменения дополняют последний снимок. */
export const HISTORY_MIN_INTERVAL_MS = 60_000;

/** Снимок данных: все ключи конфигурации в один момент. at — миллисекунды. sealed — снимок не дополняется позднейшими изменениями. */
export interface DataSnapshot {
  /** Момент снимка, миллисекунды. */
  readonly at: number;
  /** Снимок не дополняется позднейшими изменениями (явный: восстановленные данные, состояние при запуске). */
  readonly sealed: boolean;
  /** Значения по ключам конфигурации; null — по ключу ничего не сохранено. */
  readonly data: ReadonlyMap<string, string | null>;
}

/** История данных браузера: снимки по возрастанию времени и момент последнего изменения данных (null — неизвестен). */
export interface DataHistory {
  /** Когда данные браузера изменены в последний раз, миллисекунды; null — неизвестно. */
  readonly updatedAt: number | null;
  /** Снимки по возрастанию времени. */
  readonly snapshots: readonly DataSnapshot[];
}

/** Пустая история: без снимков и без известного момента обновления. */
export const EMPTY_HISTORY: DataHistory = { updatedAt: null, snapshots: [] };

/**
 * Читает текст хранилища истории в структуру DataHistory.
 * Ключи keys определяют, какие поля data карты учитывать.
 */
export function readHistory(text: string | null, keys: readonly string[]): DataHistory {
  if (!text) {
    return EMPTY_HISTORY;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  }
  catch {
    return EMPTY_HISTORY;
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return EMPTY_HISTORY;
  }

  const obj = parsed as Record<string, unknown>;

  // updatedAt: finite number → kept, otherwise null.
  let updatedAt: number | null = null;
  if (typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)) {
    updatedAt = obj.updatedAt;
  }

  // snapshots: must be an array, otherwise [].
  if (!Array.isArray(obj.snapshots)) {
    return { updatedAt, snapshots: [] };
  }

  const snapshots: DataSnapshot[] = [];

  for (const entry of obj.snapshots) {
    // Must be a non-null non-array object.
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      continue;
    }

    const e = entry as Record<string, unknown>;

    // at must be a finite number.
    if (typeof e.at !== 'number' || !Number.isFinite(e.at)) {
      continue;
    }

    // data must be a non-null non-array object.
    if (typeof e.data !== 'object' || e.data === null || Array.isArray(e.data)) {
      continue;
    }

    const dataObj = e.data as Record<string, unknown>;

    // Build the data map from keys only.
    const data = new Map<string, string | null>();
    let valid = true;

    for (const key of keys) {
      const val = dataObj[key];
      if (val === undefined || val === null) {
        data.set(key, null);
      } else if (typeof val === 'string') {
        data.set(key, val);
      } else {
        // Any other type → drop the whole entry.
        valid = false;
        break;
      }
    }

    if (!valid) {
      continue;
    }

    // sealed: boolean → kept, anything else → false.
    const sealed = typeof e.sealed === 'boolean' ? e.sealed : false;

    snapshots.push({ at: e.at, sealed, data });
  }

  // Sort ascending by at (stable).
  snapshots.sort((a, b) => a.at - b.at);

  return { updatedAt, snapshots };
}

/**
 * Записывает историю в JSON-текст для хранилища.
 */
export function writeHistory(history: DataHistory): string {
  const snapshots = history.snapshots.map((s) => ({
    at: s.at,
    sealed: s.sealed,
    data: Object.fromEntries(s.data),
  }));

  return JSON.stringify({ updatedAt: history.updatedAt, snapshots });
}

/** true: данные двух карт совпадают по смыслу (configValuesMatch). */
function mapsEqual(keys: readonly string[], a: ReadonlyMap<string, string | null>, b: ReadonlyMap<string, string | null>): boolean {
  return configValuesMatch(keys, a, b);
}

/**
 * Снимок при обнаружении изменения: если последний снимок не sealed и разница < HISTORY_MIN_INTERVAL_MS,
 * дополняет его данными; иначе добавляет новый снимок. Затем pruneSnapshots.
 */
export function captureSnapshot(
  history: DataHistory,
  keys: readonly string[],
  data: ReadonlyMap<string, string | null>,
  now: number,
): DataHistory {
  const last = history.snapshots[history.snapshots.length - 1];

  // Same data → unchanged.
  if (last && mapsEqual(keys, last.data, data)) {
    return history;
  }

  let newSnapshots: DataSnapshot[];

  if (last && !last.sealed && now - last.at >= 0 && now - last.at < HISTORY_MIN_INTERVAL_MS) {
    // Supplement the last snapshot.
    newSnapshots = [...history.snapshots.slice(0, -1), { ...last, data }];
  } else {
    // Insert at sorted position.
    newSnapshots = [...history.snapshots];
    const insertIdx = findInsertIndex(newSnapshots, now);
    newSnapshots.splice(insertIdx, 0, { at: now, sealed: false, data });
  }

  return pruneSnapshots(
    { updatedAt: now, snapshots: newSnapshots },
    now,
  );
}

/** Находит индекс вставки для at в отсортированном массиве (stable insertion). */
function findInsertIndex(snapshots: DataSnapshot[], at: number): number {
  for (let i = 0; i < snapshots.length; i++) {
    const snap = snapshots.at(i);
    if (snap && snap.at > at) {
      return i;
    }
  }
  return snapshots.length;
}

/**
 * Явный снимок (например, данные восстановлены пользователем): всегда добавляет новый sealed-снимок.
 * Не дополняет предыдущий, даже если он моложе HISTORY_MIN_INTERVAL_MS.
 */
export function pushSnapshot(
  history: DataHistory,
  keys: readonly string[],
  data: ReadonlyMap<string, string | null>,
  now: number,
): DataHistory {
  const last = history.snapshots[history.snapshots.length - 1];

  // If last snapshot has the same data AND same at → unchanged.
  if (last && mapsEqual(keys, last.data, data) && last.at === now) {
    return history;
  }

  const newSnapshots = [...history.snapshots, { at: now, sealed: true, data }];

  return pruneSnapshots(
    { updatedAt: now, snapshots: newSnapshots },
    now,
  );
}

/**
 * Снимок при старте приложения: если данные отличаются от последнего — добавляет sealed-снимок,
 * но сохраняет updatedAt как был.
 */
export function observeSnapshot(
  history: DataHistory,
  keys: readonly string[],
  data: ReadonlyMap<string, string | null>,
  now: number,
): DataHistory {
  const last = history.snapshots[history.snapshots.length - 1];

  // Same data → unchanged.
  if (last && mapsEqual(keys, last.data, data)) {
    return history;
  }

  const newSnapshots = [...history.snapshots, { at: now, sealed: true, data }];

  return pruneSnapshots(
    { updatedAt: history.updatedAt, snapshots: newSnapshots },
    now,
  );
}

/**
 * Удаляет снимки, которые уже никогда не покажутся: не выбранные ни одним сроком
 * и старше младшего срока. Оставляет снимок, если:
 *   (a) его at > now − offsetMs младшего срока, или
 *   (b) он выбран хотя бы для одного срока (последний снимок с at <= now − срок), или
 *   (c) это последний снимок.
 */
export function pruneSnapshots(history: DataHistory, now: number): DataHistory {
  const snapshots = history.snapshots;
  const youngest = HISTORY_TIERS[0];
  if (snapshots.length === 0 || youngest === undefined) {
    return history;
  }

  const selectedForTiers = new Set<number>();

  for (const tier of HISTORY_TIERS) {
    const cutoff = now - tier.offsetMs;
    // Выбранный снимок: наибольший at среди at <= cutoff.
    for (let i = snapshots.length - 1; i >= 0; i--) {
      const snap = snapshots[i];
      if (snap !== undefined && snap.at <= cutoff) {
        selectedForTiers.add(i);
        break;
      }
    }
  }

  const kept: DataSnapshot[] = [];
  const lastIndex = snapshots.length - 1;

  for (let i = 0; i <= lastIndex; i++) {
    const snap = snapshots[i];
    if (snap === undefined) {
      continue;
    }
    const isYoung = snap.at > now - youngest.offsetMs;
    const isSelected = selectedForTiers.has(i);
    const isLast = i === lastIndex;

    if (isYoung || isSelected || isLast) {
      kept.push(snap);
    }
  }

  return { updatedAt: history.updatedAt, snapshots: kept };
}

/** Доступность версии для восстановления: available — можно вернуть; missing — снимка нет; same — совпадает с текущими данными. */
export type VersionAvailability = 'available' | 'missing' | 'same';

/** Версия истории: срок, снятый для него снимок и можно ли к нему вернуться. */
export interface HistoryVersion {
  readonly tier: HistoryTier;
  /** Снимок срока; null — настолько давнего снимка нет. */
  readonly snapshot: DataSnapshot | null;
  readonly availability: VersionAvailability;
}

/**
 * Для каждого тира выбирает снимок и определяет доступность.
 * snapshot для тира — снимок с наибольшим at среди тех, что ≤ now − tier.offsetMs.
 * availability: 'missing' когда снимка нет; 'same' когда current совпадает с снимком; иначе 'available'.
 */
export function selectVersions(
  history: DataHistory,
  keys: readonly string[],
  current: ReadonlyMap<string, string | null> | null,
  now: number,
): readonly HistoryVersion[] {
  return HISTORY_TIERS.map((tier) => {
    const cutoff = now - tier.offsetMs;
    let snapshot: DataSnapshot | null = null;

    // Найдем снимок с наибольшим at <= cutoff.
    for (let i = history.snapshots.length - 1; i >= 0; i--) {
      const snap = history.snapshots.at(i);
      if (snap && snap.at <= cutoff) {
        snapshot = snap;
        break;
      }
    }

    let availability: VersionAvailability;
    if (snapshot === null) {
      availability = 'missing';
    } else if (current !== null && configValuesMatch(keys, current, snapshot.data)) {
      availability = 'same';
    } else {
      availability = 'available';
    }

    return { tier, snapshot, availability };
  });
}
