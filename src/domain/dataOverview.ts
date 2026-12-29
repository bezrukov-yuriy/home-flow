/** Сводка данных конфигурации: подсчёт записей и сравнение браузера с облаком. */

import { configValuesEqual } from './config';

/** Раздел данных конфигурации: ключ хранилища и его название для показа. */
export interface ConfigSection {
  readonly key: string;
  readonly label: string;
}

/** Сводка одного раздела: сколько в нём записей. */
export interface SectionOverview {
  readonly key: string;
  readonly label: string;
  readonly count: number;
}

/** Значение ключа, означающее «здесь ничего нет»: пустой текст (в том числе null) или пустой массив. */
function isStoredValueEmpty(text: string | null | undefined): boolean {
  const value = (text ?? '').trim();
  return value === '' || value === '[]';
}

/**
 * Равны ли два значения ключа по смыслу: пустые формы (пустой текст, null, пустой массив) —
 * одно и то же; остальное сравнивается как JSON без учёта порядка ключей.
 */
function sameStoredValue(a: string | null | undefined, b: string | null | undefined): boolean {
  const leftEmpty = isStoredValueEmpty(a);
  const rightEmpty = isStoredValueEmpty(b);
  if (leftEmpty || rightEmpty) {
    return leftEmpty && rightEmpty;
  }
  return configValuesEqual(a ?? '', b ?? '');
}

/** Различие одного раздела между данными браузера и облака. */
export interface SectionDifference {
  readonly key: string;
  readonly label: string;
  readonly localCount: number;
  readonly cloudCount: number;
  /** Раздел отличается: разное количество или разные записи. */
  readonly changed: boolean;
  /** Названия записей, которые есть только в данных браузера (в порядке их следования), с повторами. */
  readonly localOnly: readonly string[];
  /** Названия записей, которые есть только в облачных данных. */
  readonly cloudOnly: readonly string[];
}

/**
 * Возвращает читаемое имя одной записи: для строки — обрезанную строку;
 * для объекта — поле `title` или `name` (строка), при наличии строки `time` добавляет «time title»;
 * для любого другого типа — пустую строку.
 */
export function itemName(item: unknown): string {
  if (typeof item === 'string') {
    return item.trim();
  }

  if (Array.isArray(item) || typeof item !== 'object' || item === null) {
    return '';
  }

  const obj = item as Record<string, unknown>;
  let title: string | undefined;

  if (typeof obj.title === 'string') {
    title = obj.title.trim();
  } else if (typeof obj.name === 'string') {
    title = obj.name.trim();
  }

  if (!title) {
    return '';
  }

  if (typeof obj.time === 'string') {
    const time = obj.time.trim();
    if (time) {
      return `${time} ${title}`;
    }
  }

  return title;
}

/**
 * Возвращает массив имён записей из текста хранилища.
 * Если текст — JSON-массив → имена элементов (пустые пропускаются);
 * иначе → непустые обрезанные строки после разделения по переносам.
 */
export function itemNames(text: string | null | undefined): string[] {
  if (!text) {
    return [];
  }

  const trimmed = text.trim();
  if (!trimmed) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  }
  catch {
    // Не JSON — разбиваем по строкам.
    return trimmed.split('\n').map((line) => line.trim()).filter((line) => line.length > 0);
  }

  if (!Array.isArray(parsed)) {
    // JSON есть, но не массив — разбиваем по строкам.
    return trimmed.split('\n').map((line) => line.trim()).filter((line) => line.length > 0);
  }

  // JSON-массив: имена элементов, пустые пропускаем.
  return parsed.map(itemName).filter((name) => name.length > 0);
}

/**
 * Подсчитывает число записей в тексте хранилища.
 * Если текст — JSON-массив → его длина; иначе → число непустых строк; пустой/null → 0.
 */
export function countItems(text: string | null | undefined): number {
  if (!text) {
    return 0;
  }

  const trimmed = text.trim();
  if (!trimmed) {
    return 0;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  }
  catch {
    // Не JSON — считаем непустые строки.
    return trimmed.split('\n').filter((line) => line.trim().length > 0).length;
  }

  if (Array.isArray(parsed)) {
    return parsed.length;
  }

  // JSON есть, но не массив — считаем непустые строки.
  return trimmed.split('\n').filter((line) => line.trim().length > 0).length;
}

/**
 * Для каждого раздела возвращает сводку: ключ, название и число записей.
 * Отсутствующий ключ считается как 0 записей.
 */
export function overviewSections(
  sections: readonly ConfigSection[],
  values: ReadonlyMap<string, string | null>,
): SectionOverview[] {
  return sections.map((section) => ({
    key: section.key,
    label: section.label,
    count: countItems(values.get(section.key) ?? null),
  }));
}

/**
 * Для каждого раздела вычисляет различия между локальными и облачными данными.
 * changed — true, если значения по смыслу отличаются (с учётом пустых значений и порядка ключей JSON).
 * localOnly / cloudOnly — мультимножественная разница имён записей.
 */
export function diffSections(
  sections: readonly ConfigSection[],
  local: ReadonlyMap<string, string | null>,
  cloud: ReadonlyMap<string, string>,
): SectionDifference[] {
  return sections.map((section) => {
    const localText = local.get(section.key) ?? null;
    const cloudText = cloud.get(section.key) ?? null;

    const localCount = countItems(localText);
    const cloudCount = countItems(cloudText);

    // Раздел отличается, когда значения ключа различаются по смыслу (с точностью до формы пустого
    // значения и порядка ключей JSON).
    const changed = !sameStoredValue(localText, cloudText);

    const localNames = itemNames(localText);
    const cloudNames = itemNames(cloudText);

    // Мультимножественная разница: имя, встречающееся k раз больше на одной стороне,
    // появляется k раз в порядке этой стороны.
    const cloudCounts = new Map<string, number>();
    for (const name of cloudNames) {
      cloudCounts.set(name, (cloudCounts.get(name) ?? 0) + 1);
    }

    const localOnly: string[] = [];
    for (const name of localNames) {
      const count = cloudCounts.get(name) ?? 0;
      if (count > 0) {
        cloudCounts.set(name, count - 1);
      } else {
        localOnly.push(name);
      }
    }

    const localCounts = new Map<string, number>();
    for (const name of localNames) {
      localCounts.set(name, (localCounts.get(name) ?? 0) + 1);
    }

    const cloudOnly: string[] = [];
    for (const name of cloudNames) {
      const count = localCounts.get(name) ?? 0;
      if (count > 0) {
        localCounts.set(name, count - 1);
      } else {
        cloudOnly.push(name);
      }
    }

    return {
      key: section.key,
      label: section.label,
      localCount,
      cloudCount,
      changed,
      localOnly,
      cloudOnly,
    };
  });
}
