/**
 * Скрытые вкладки: какие вкладки переключателя не показывать.
 * Состояние хранится текстом — JSON-массив id вкладок — и входит в файл конфигурации.
 * Чистая логика без DOM и хранилища.
 */

/** Оставляет из списка только известные id — по одному, в порядке переключателя. */
function knownTabs(ids: Iterable<string>, known: readonly string[]): readonly string[] {
  const requested = new Set(ids);
  return known.filter((id) => requested.has(id));
}

/**
 * Читает сохранённый список скрытых вкладок.
 *
 * Годятся только известные id; повторы, элементы других типов и лишнее отбрасываются,
 * порядок — порядок переключателя. Пустой текст (в файле конфигурации нет значения),
 * не-JSON и не массив означают, что не скрыта ни одна вкладка. Скрыть все вкладки нельзя:
 * переключатель всегда что-то показывает, поэтому такой список читается как пустой.
 */
export function parseHiddenTabs(text: string | null, known: readonly string[]): readonly string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text ?? '');
  }
  catch {
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }
  const hidden = knownTabs(
    parsed.filter((id): id is string => typeof id === 'string'),
    known,
  );
  return hidden.length === known.length ? [] : hidden;
}

/** Текст хранилища и файла конфигурации для списка скрытых вкладок: JSON-массив id. */
export function hiddenTabsText(hidden: readonly string[]): string {
  return JSON.stringify(hidden);
}

/** id видимых вкладок в порядке переключателя. */
export function visibleTabs(known: readonly string[], hidden: readonly string[]): readonly string[] {
  const hiddenSet = new Set(hidden);
  return known.filter((id) => !hiddenSet.has(id));
}

/**
 * Скрывает или показывает вкладку и возвращает новый список скрытых в порядке переключателя.
 * Неизвестный id, повторное скрытие или показ и попытка скрыть последнюю видимую вкладку
 * ничего не меняют — возвращается прежний список.
 */
export function withTabHidden(
  hidden: readonly string[],
  id: string,
  isHidden: boolean,
  known: readonly string[],
): readonly string[] {
  if (!known.includes(id) || hidden.includes(id) === isHidden) {
    return hidden;
  }
  const next = new Set(hidden);
  if (isHidden) {
    next.add(id);
  } else {
    next.delete(id);
  }
  const ordered = knownTabs(next, known);
  // Последнюю видимую вкладку скрыть нельзя: переключатель всегда что-то показывает.
  return ordered.length === known.length ? hidden : ordered;
}

/**
 * Единственная видимая вкладка — в окне настройки её галочку нельзя снять;
 * null — если видимых вкладок несколько или ни одной.
 */
export function lastVisibleTab(known: readonly string[], hidden: readonly string[]): string | null {
  const visible = visibleTabs(known, hidden);
  return visible.length === 1 ? (visible[0] ?? null) : null;
}
