/**
 * Файл конфигурации: снимок данных приложения из хранилища — расписание и задачи.
 * Чистая логика без DOM, хранилища и таймеров; текущее время передаётся параметром now.
 */

/** Идентификатор приложения в файле конфигурации. */
export const CONFIG_APP = 'home-flow';

/** Версия формата файла конфигурации. Файл более новой версии не читается. */
export const CONFIG_VERSION = 1;

/** Текст, которым затирается ключ, если в файле для него нет значения: приложения читают его как пустой список. */
export const EMPTY_STORED_TEXT = '';

/** Значение файла, которое возвращается в хранилище JSON-текстом. */
type JsonContainer = readonly unknown[] | Readonly<Record<string, unknown>>;

/** Значение одного ключа в файле: разобранный массив или объект, а для не-JSON — исходный текст хранилища. */
export type ConfigValue = string | JsonContainer;

/** Значение файла, которое нельзя записать в хранилище. */
const INVALID_VALUE = Symbol('invalid');

function isJsonContainer(value: unknown): value is JsonContainer {
  return Array.isArray(value) || (typeof value === 'object' && value !== null);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Переводит текст хранилища в значение файла: JSON-массив или объект — разобранными, прочее — как есть. */
function toConfigValue(text: string): ConfigValue {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  }
  catch {
    return text;
  }
  return isJsonContainer(parsed) ? parsed : text;
}

/** Переводит значение файла в текст хранилища; INVALID_VALUE — если тип значения не подходит. */
function toStoredText(value: unknown): string | typeof INVALID_VALUE {
  if (value === undefined || value === null) {
    return EMPTY_STORED_TEXT;
  }
  if (typeof value === 'string') {
    return value;
  }
  return isJsonContainer(value) ? JSON.stringify(value) : INVALID_VALUE;
}

/**
 * Собирает JSON-текст файла конфигурации: app, version, savedAt и data со значениями по ключам
 * в порядке карты stored; null — по ключу ничего не сохранено.
 *
 * Значение хранилища, являющееся JSON-массивом или объектом, попадает в файл разобранным,
 * чтобы файл можно было читать и править руками; остальное — исходным текстом.
 */
export function buildConfig(stored: ReadonlyMap<string, string | null>, now: Date): string {
  const data = Object.fromEntries([...stored].map(([key, text]) => [key, text === null ? null : toConfigValue(text)]));
  const config = { app: CONFIG_APP, version: CONFIG_VERSION, savedAt: now.toISOString(), data };
  return `${JSON.stringify(config, null, 2)}\n`;
}

/** Успешный разбор файла конфигурации. */
export interface ConfigParseSuccess {
  readonly ok: true;
  /** Текст для записи в хранилище по каждому ключу из keys. Пустая строка — в файле нет значения, прежние данные ключа стираются. */
  readonly values: ReadonlyMap<string, string>;
}

/** Неудачный разбор файла конфигурации. */
export interface ConfigParseFailure {
  readonly ok: false;
  /** format — это не файл конфигурации приложения; value — у известного ключа значение неподдерживаемого типа. */
  readonly reason: 'format' | 'value';
  /** Ключ с неподдерживаемым значением — только для reason 'value'. */
  readonly key?: string;
}

/** Результат разбора файла конфигурации. */
export type ConfigParseResult = ConfigParseSuccess | ConfigParseFailure;

/**
 * Читает файл конфигурации, собранный buildConfig.
 *
 * Из data берутся только ключи из keys, остальные игнорируются. Массив или объект возвращаются
 * JSON-текстом, строка — как есть, отсутствие значения или null — пустой строкой.
 * Возвращает ok: false с reason 'format', если это не JSON, не объект этого приложения,
 * без объекта data или версии новее CONFIG_VERSION; с reason 'value' — если у ключа
 * число, логическое значение и т. п.
 */
export function parseConfig(text: string, keys: readonly string[]): ConfigParseResult {
  let root: unknown;
  try {
    root = JSON.parse(text);
  }
  catch {
    return { ok: false, reason: 'format' };
  }
  if (!isRecord(root) || root.app !== CONFIG_APP || !isRecord(root.data)) {
    return { ok: false, reason: 'format' };
  }
  const version = root.version === undefined ? CONFIG_VERSION : root.version;
  if (typeof version !== 'number' || version > CONFIG_VERSION) {
    return { ok: false, reason: 'format' };
  }

  const values = new Map<string, string>();
  for (const key of keys) {
    const stored = toStoredText(root.data[key]);
    if (stored === INVALID_VALUE) {
      return { ok: false, reason: 'value', key };
    }
    values.set(key, stored);
  }
  return { ok: true, values };
}

/** Имя файла конфигурации с локальной датой: home-flow-ГГГГ-ММ-ДД.json. */
export function configFileName(now: Date): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${CONFIG_APP}-${now.getFullYear()}-${month}-${day}.json`;
}
