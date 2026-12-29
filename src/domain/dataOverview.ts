/** Сводка данных конфигурации: подсчёт записей и сравнение браузера с облаком. */

import { configValuesEqual, jsonEqual } from './config';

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

/** Сторона конфликта синхронизации: данные браузера или облака. */
export type DiffSide = 'local' | 'cloud';

/** Запись, которая есть с обеих сторон под одним именем, но с разным содержимым. */
export interface ItemChange {
  /** Имя записи — по нему запись найдена с обеих сторон. */
  readonly name: string;
  /** Подробности записи браузера (`itemDetails`): «выполнена», «2 кг», «метка 🌅». */
  readonly localDetails: string;
  /** Подробности облачной записи. */
  readonly cloudDetails: string;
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
  /**
   * Записи с одним именем по обе стороны, содержимое которых различается: отметка «выполнено»,
   * количество, единицы, «куплено», метка события. В порядке записей браузера.
   */
  readonly changedItems: readonly ItemChange[];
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
 * Записи из текста хранилища: JSON-массив — его элементы как есть (объекты, строки, прочее);
 * всякий другой текст — непустые обрезанные строки (текст в старом формате, JSON-объект);
 * пустой текст и null — пустой массив.
 */
export function parseItems(text: string | null | undefined): unknown[] {
  if (!text) {
    return [];
  }

  const trimmed = text.trim();
  if (!trimmed) {
    return [];
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return parsed;
    }
  }
  catch {
    // Не JSON — записи по строкам.
  }

  return trimmed.split('\n').map((line) => line.trim()).filter((line) => line.length > 0);
}

/**
 * Возвращает массив имён записей из текста хранилища: имена элементов JSON-массива
 * (пустые пропускаются) или непустые обрезанные строки прочего текста.
 */
export function itemNames(text: string | null | undefined): string[] {
  return parseItems(text).map(itemName).filter((name) => name.length > 0);
}

/**
 * Читаемые подробности записи вне её имени — то, что может отличиться при том же имени:
 * для задачи — «выполнена» или «не выполнена»; для продукта — количество с единицей («2 кг»,
 * «10») и «куплено»; для события расписания — метка («метка 🌅», «без метки»).
 * Строка и запись неопознанного вида — пустая строка.
 */
export function itemDetails(item: unknown): string {
  if (typeof item !== 'object' || item === null || Array.isArray(item)) {
    return '';
  }

  const obj = item as Record<string, unknown>;

  // Событие расписания: {icon, title, time}
  if (typeof obj.time === 'string' || typeof obj.icon === 'string') {
    const icon = typeof obj.icon === 'string' ? obj.icon.trim() : '';
    return icon === '' ? 'без метки' : `метка ${icon}`;
  }

  // Продукт: {name, count, unit, check}
  if (typeof obj.name === 'string') {
    const count = typeof obj.count === 'number' ? String(obj.count) : '';
    const unit = typeof obj.unit === 'string' ? obj.unit.trim() : '';
    const amount = unit === '' ? count : count === '' ? unit : `${count} ${unit}`;
    if (obj.check === true) {
      return amount === '' ? 'куплено' : `${amount}, куплено`;
    }
    return amount;
  }

  // Задача: {check, title, dateStart, dateEnd}
  if (typeof obj.title === 'string') {
    return obj.check === true ? 'выполнена' : 'не выполнена';
  }

  return '';
}

/**
 * Подсчитывает число записей в тексте хранилища: длина JSON-массива, иначе число непустых
 * строк; пустой/null → 0.
 */
export function countItems(text: string | null | undefined): number {
  return parseItems(text).length;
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
 * changedItems — записи, найденные с обеих сторон под одним именем, но с разным содержимым.
 */
export function diffSections(
  sections: readonly ConfigSection[],
  local: ReadonlyMap<string, string | null>,
  cloud: ReadonlyMap<string, string>,
): SectionDifference[] {
  return sections.map((section) => {
    const localText = local.get(section.key) ?? null;
    const cloudText = cloud.get(section.key) ?? null;

    const localItems = parseItems(localText);
    const cloudItems = parseItems(cloudText);

    // Запись браузера соединяется с первой свободной записью облака с тем же именем.
    // Непарные образуют «только здесь», парные с разным содержимым — changedItems;
    // записи без имени ни с чем не соединяются и в списки не попадают.
    const paired = new Set<number>();
    const localOnly: string[] = [];
    const changedItems: ItemChange[] = [];

    for (const localItem of localItems) {
      const name = itemName(localItem);
      if (name === '') {
        continue;
      }

      const match = cloudItems.findIndex((cloudItem, index) => !paired.has(index) && itemName(cloudItem) === name);
      if (match < 0) {
        localOnly.push(name);
        continue;
      }

      paired.add(match);
      const cloudItem = cloudItems[match];
      if (cloudItem === undefined || !jsonEqual(localItem, cloudItem)) {
        changedItems.push({ name, localDetails: itemDetails(localItem), cloudDetails: itemDetails(cloudItem) });
      }
    }

    const cloudOnly: string[] = [];
    cloudItems.forEach((cloudItem, index) => {
      if (paired.has(index)) {
        return;
      }
      const name = itemName(cloudItem);
      if (name !== '') {
        cloudOnly.push(name);
      }
    });

    // Раздел отличается, когда значения ключа различаются по смыслу (с точностью до формы пустого
    // значения и порядка ключей JSON).
    return {
      key: section.key,
      label: section.label,
      localCount: localItems.length,
      cloudCount: cloudItems.length,
      changed: !sameStoredValue(localText, cloudText),
      localOnly,
      cloudOnly,
      changedItems,
    };
  });
}

/** Как сторона названа в строке отличия. */
const SIDE_PHRASE: Readonly<Record<DiffSide, string>> = {
  local: 'в браузере',
  cloud: 'в облаке',
};

/**
 * Пояснение у изменившегося раздела, где видимых отличий нет: записи те же,
 * различается только их порядок или служебные поля (даты задач).
 */
export const NO_VISIBLE_DIFFERENCE = 'Записи те же — отличается только порядок или даты';

/**
 * Строки отличий раздела для карточки одной стороны — по строке на запись:
 * ««Название» — только здесь» для записей, которых нет на другой стороне, и
 * ««Название» — в браузере …, в облаке …» для записей с одним именем и разными
 * подробностями (сторона карточки называется первой; равные подробности не перечисляются).
 * Пустой массив — изменившемуся разделу есть что сказать только общим пояснением
 * (NO_VISIBLE_DIFFERENCE).
 */
export function sectionDifferenceLines(diff: SectionDifference, side: DiffSide): string[] {
  const there: DiffSide = side === 'local' ? 'cloud' : 'local';
  const only = side === 'local' ? diff.localOnly : diff.cloudOnly;
  const lines = only.map((name) => `«${name}» — только здесь`);

  for (const item of diff.changedItems) {
    if (item.localDetails === item.cloudDetails) {
      continue;
    }
    const hereDetails = side === 'local' ? item.localDetails : item.cloudDetails;
    const thereDetails = side === 'local' ? item.cloudDetails : item.localDetails;
    lines.push(`«${item.name}» — ${SIDE_PHRASE[side]} ${hereDetails}, ${SIDE_PHRASE[there]} ${thereDetails}`);
  }

  return lines;
}
