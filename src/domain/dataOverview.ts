/** Сводка данных конфигурации: подсчёт записей и сравнение браузера с облаком. */

import { configValuesEqual, jsonEqual } from './config';

/** Раздел данных конфигурации: ключ хранилища и его название для показа. */
export interface ConfigSection {
  readonly key: string;
  readonly label: string;
  /** true — раздел задач: в окне конфликта его отличия показываются строками-задачами (diffTaskPairs), а не текстом. */
  readonly tasks?: boolean;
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
  /**
   * Отличия задач парами — только у разделов задач (ConfigSection.tasks): задачи, которые есть
   * лишь с одной стороны, и пары с разной отметкой «выполнено» (diffTaskPairs). Прочие разделы
   * поля не имеют.
   */
  readonly tasks?: readonly TaskPairDiff[];
}

/** Состояние задачи на одной стороне сравнения. */
export interface TaskState {
  readonly done: boolean;
}

/**
 * Задача с одним названием по обе стороны: задача браузера и задача облака;
 * null — на этой стороне её нет.
 */
export interface TaskPairDiff {
  readonly title: string;
  readonly local: TaskState | null;
  readonly cloud: TaskState | null;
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
 * Значение null у любой стороны читается как «здесь ничего нет» — поэтому тем же сравнением
 * пользуется предпросмотр возврата версии (restoreChanges): «браузер» — текущие данные, «облако» — версия.
 */
export function diffSections(
  sections: readonly ConfigSection[],
  local: ReadonlyMap<string, string | null>,
  cloud: ReadonlyMap<string, string | null>,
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
      ...(section.tasks === true ? { tasks: diffTaskPairs(localItems, cloudItems) } : {}),
    };
  });
}

/** Как сторона названа в строке отличия. */
const SIDE_PHRASE: Readonly<Record<DiffSide, string>> = {
  local: 'в браузере',
  cloud: 'в облаке',
};

/**
 * Задача ли запись: объект со строкой `title` и без полей события расписания (`time`, `icon`)
 * и продукта (`name`). Возвращает состояние задачи или null — запись не задача.
 */
function taskState(item: unknown): TaskState | null {
  if (typeof item !== 'object' || item === null || Array.isArray(item)) {
    return null;
  }
  const obj = item as Record<string, unknown>;
  if (typeof obj.title !== 'string' || typeof obj.time === 'string' || typeof obj.icon === 'string' || typeof obj.name === 'string') {
    return null;
  }
  return { done: obj.check === true };
}

/**
 * Отличия двух списков задач: задачи, которые есть только с одной стороны, и пары задач
 * с одним названием, у которых разная отметка «выполнено». Соединение — как в diffSections:
 * задача браузера соединяется с первой свободной задачей облака с тем же названием.
 * Парные задачи с одной отметкой видимым образом не отличаются (только даты) — в список
 * не попадают. Порядок: в порядке записей браузера, затем записи, которые есть только в облаке.
 */
export function diffTaskPairs(localItems: readonly unknown[], cloudItems: readonly unknown[]): TaskPairDiff[] {
  const paired = new Set<number>();
  const pairs: TaskPairDiff[] = [];

  for (const localItem of localItems) {
    const local = taskState(localItem);
    if (local === null) {
      continue;
    }
    const title = itemName(localItem);
    if (title === '') {
      continue;
    }

    const match = cloudItems.findIndex(
      (cloudItem, index) => !paired.has(index) && taskState(cloudItem) !== null && itemName(cloudItem) === title,
    );
    if (match < 0) {
      pairs.push({ title, local, cloud: null });
      continue;
    }

    paired.add(match);
    const cloudItem = cloudItems[match];
    const cloud = cloudItem === undefined ? null : taskState(cloudItem);
    if (cloud !== null && cloud.done !== local.done) {
      pairs.push({ title, local, cloud });
    }
  }

  cloudItems.forEach((cloudItem, index) => {
    if (paired.has(index)) {
      return;
    }
    const cloud = taskState(cloudItem);
    const title = itemName(cloudItem);
    if (cloud !== null && title !== '') {
      pairs.push({ title, local: null, cloud });
    }
  });

  return pairs;
}

/** Как строка задачи в карточке относится к другой стороне. */
export type TaskDiffKind =
  /** Задача есть только в этой версии. */
  | 'added'
  /** Задача есть только в другой версии — здесь её нет. */
  | 'removed'
  /** Задача есть в обеих версиях, но с разной отметкой «выполнено». */
  | 'changed';

/** Строка задачи в карточке одной стороны окна конфликта. */
export interface TaskDiffRow {
  readonly kind: TaskDiffKind;
  readonly title: string;
  /** Отметка «выполнено» для кружка строки: у задачи этой версии — её отметка, у отсутствующей здесь — отметка другой стороны. */
  readonly done: boolean;
  /** Пояснение: где задача есть или чем отличаются стороны. */
  readonly note: string;
}

/** «выполнена» / «не выполнена». */
function taskStateText(done: boolean): string {
  return done ? 'выполнена' : 'не выполнена';
}

/**
 * Строки задач для карточки одной стороны — по строке на пару из diffTaskPairs:
 * «есть только здесь» (задача лишь в этой версии), «есть только на другой стороне» (здесь её нет)
 * и «в браузере …, в облаке …» для пары с разной отметкой. Отметка отсутствующей здесь задачи —
 * отметка другой стороны: строка показывает, что уйдёт или появится.
 */
export function taskDiffRows(tasks: readonly TaskPairDiff[], side: DiffSide): TaskDiffRow[] {
  const there: DiffSide = side === 'local' ? 'cloud' : 'local';
  return tasks.map((pair) => {
    const here = side === 'local' ? pair.local : pair.cloud;
    const other = side === 'local' ? pair.cloud : pair.local;
    if (here === null) {
      return { kind: 'removed', title: pair.title, done: other?.done ?? false, note: `есть только ${SIDE_PHRASE[there]}` };
    }
    if (other === null) {
      return { kind: 'added', title: pair.title, done: here.done, note: `есть только ${SIDE_PHRASE[side]}` };
    }
    return {
      kind: 'changed',
      title: pair.title,
      done: here.done,
      note: `${SIDE_PHRASE[side]} ${taskStateText(here.done)}, ${SIDE_PHRASE[there]} ${taskStateText(other.done)}`,
    };
  });
}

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

/** Как изменение возврата версии относится к текущим данным. */
export type RestoreChangeKind =
  /** Запись есть только в версии — после возврата она появится. */
  | 'added'
  /** Запись есть только в текущих данных — после возврата она исчезнет. */
  | 'removed'
  /** Запись есть и в текущих данных, и в версии, но с разным содержимым. */
  | 'changed';

/** Одно изменение возврата версии: запись, которую возврат добавит, уберёт или изменит. */
export interface RestoreChange {
  readonly kind: RestoreChangeKind;
  /** Имя записи (itemName): название задачи или продукта, «время название» события. */
  readonly title: string;
  /**
   * Отметка «выполнено» для кружка строки — какой она станет после возврата
   * (у исчезающей задачи — какая она сейчас); null — запись не задача, кружка нет.
   */
  readonly done: boolean | null;
  /** Пояснение: что возврат сделает с записью — «появится», «исчезнет», «сейчас …, в версии …». */
  readonly note: string;
}

/** Изменившийся раздел для предпросмотра возврата версии. */
export interface RestoreSection {
  readonly key: string;
  readonly label: string;
  /**
   * Изменения раздела — по строке на запись. Пусто — записи те же, различается только
   * их порядок или служебные поля (NO_VISIBLE_DIFFERENCE).
   */
  readonly changes: readonly RestoreChange[];
}

/** Пояснения появившейся и исчезнувшей записи — не зависят от рода записи. */
export const RESTORE_NOTES = {
  added: 'появится',
  removed: 'исчезнет',
} as const;

/** Порядок изменений в разделе: появившиеся, исчезнувшие, изменившиеся — как «insertions, deletions» в сводке git. */
const RESTORE_KIND_ORDER: Readonly<Record<RestoreChangeKind, number>> = {
  added: 0,
  removed: 1,
  changed: 2,
};

/**
 * Изменения раздела без строк-задач: записи только в версии — «появится», только в текущих
 * данных — «исчезнет», в обеих с разными подробностями — «changed» с пояснением
 * «сейчас <подробности>, в версии <подробности>». Записи без имени не перечисляются.
 */
function restoreItemChanges(diff: SectionDifference): RestoreChange[] {
  const changes: RestoreChange[] = [];
  for (const name of diff.cloudOnly) {
    changes.push({ kind: 'added', title: name, done: null, note: RESTORE_NOTES.added });
  }
  for (const name of diff.localOnly) {
    changes.push({ kind: 'removed', title: name, done: null, note: RESTORE_NOTES.removed });
  }
  for (const item of diff.changedItems) {
    if (item.localDetails === item.cloudDetails) {
      continue;
    }
    changes.push({
      kind: 'changed',
      title: item.name,
      done: null,
      note: `сейчас ${item.localDetails}, в версии ${item.cloudDetails}`,
    });
  }
  return changes;
}

/**
 * Изменения раздела задач — по парам diffTaskPairs: пары с одной отметкой (различаются только
 * даты) видимого изменения не дают. Кружок строки — каким отметка станет после возврата;
 * у исчезающей задачи — какая она сейчас.
 */
function restoreTaskChanges(tasks: readonly TaskPairDiff[]): RestoreChange[] {
  const changes: RestoreChange[] = [];
  for (const pair of tasks) {
    const current = pair.local;
    const target = pair.cloud;
    if (current === null && target !== null) {
      changes.push({ kind: 'added', title: pair.title, done: target.done, note: RESTORE_NOTES.added });
    } else if (current !== null && target === null) {
      changes.push({ kind: 'removed', title: pair.title, done: current.done, note: RESTORE_NOTES.removed });
    } else if (current !== null && target !== null) {
      changes.push({
        kind: 'changed',
        title: pair.title,
        done: target.done,
        note: `сейчас ${taskStateText(current.done)}, в версии ${taskStateText(target.done)}`,
      });
    }
  }
  return changes;
}

/**
 * Предпросмотр возврата версии относительно текущих данных: изменившиеся разделы (в порядке
 * `sections`) с изменениями по записям — что возврат добавит, уберёт и изменит. Стороны
 * сравнения — как в diffSections, где «браузер» — текущие данные, «облако» — версия.
 * В разделах задач (ConfigSection.tasks) изменения — строки-задачи с отметкой для кружка;
 * в остальных разделах кружка нет (done === null). Внутри раздела изменения идут по виду:
 * появившиеся, исчезнувшие, изменившиеся. Не изменившиеся разделы в предпросмотр не попадают;
 * пустой список изменений изменившегося раздела означает, что записи те же — различается
 * только порядок или даты (NO_VISIBLE_DIFFERENCE).
 */
export function restoreChanges(
  sections: readonly ConfigSection[],
  current: ReadonlyMap<string, string | null>,
  version: ReadonlyMap<string, string | null>,
): RestoreSection[] {
  const result: RestoreSection[] = [];
  for (const diff of diffSections(sections, current, version)) {
    if (!diff.changed) {
      continue;
    }
    const changes = diff.tasks === undefined ? restoreItemChanges(diff) : restoreTaskChanges(diff.tasks);
    changes.sort((a, b) => RESTORE_KIND_ORDER[a.kind] - RESTORE_KIND_ORDER[b.kind]);
    result.push({ key: diff.key, label: diff.label, changes });
  }
  return result;
}
