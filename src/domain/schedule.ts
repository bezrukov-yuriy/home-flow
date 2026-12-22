import type { ParseIssue, ParseResult, ScheduleEvent, StoredEvent, TimeOfDay } from './types';

export const FORMAT_MESSAGE = 'ожидается формат «ЧЧ:ММ название» — можно с эмодзи в начале, например: 🌅 09:00 встать';
export const MISSING_LABEL_MESSAGE = 'после времени нет названия';
export const TIME_RANGE_MESSAGE = 'время должно быть в пределах 00:00–23:59';

/** Форматирует время как нуль-заполненную строку ЧЧ:ММ. */
export function formatTime(time: TimeOfDay): string {
  const hour = String(time.hour).padStart(2, '0');
  const minute = String(time.minute).padStart(2, '0');
  return `${hour}:${minute}`;
}

/** Разбирает текст расписания на события и проблемы. */
export function parseSchedule(text: string): ParseResult {
  const lines = text.split(/\r\n|\n|\r/);
  const events: ScheduleEvent[] = [];
  const issues: ParseIssue[] = [];
  // Метка в начале строки необязательна: «🌅 09:00 встать» и «09:00 встать» — оба события.
  const pattern = /^(?:(\S+)\s+)?(\d{1,2}:\d{2})(?:\s+(.*))?$/;

  for (let i = 0; i < lines.length; i++) {
    const originalLine = lines[i];
    if (originalLine === undefined) {
      continue;
    }
    const lineNumber = i + 1;
    const trimmed = originalLine.trim();

    if (trimmed === '') {
      continue;
    }

    const match = trimmed.match(pattern);

    if (match === null) {
      issues.push({
        line: lineNumber,
        text: originalLine,
        reason: 'format',
        message: FORMAT_MESSAGE,
      });
      continue;
    }

    const emoji = match[1] ?? '';
    const timeStr = match[2];
    const labelCapture = match[3];

    if (timeStr === undefined) {
      issues.push({
        line: lineNumber,
        text: originalLine,
        reason: 'format',
        message: FORMAT_MESSAGE,
      });
      continue;
    }

    if (labelCapture === undefined) {
      issues.push({
        line: lineNumber,
        text: originalLine,
        reason: 'missing-label',
        message: MISSING_LABEL_MESSAGE,
      });
      continue;
    }

    const timeParts = timeStr.split(':');
    const hourStr = timeParts[0];
    const minuteStr = timeParts[1];
    if (hourStr === undefined || minuteStr === undefined) {
      issues.push({
        line: lineNumber,
        text: originalLine,
        reason: 'format',
        message: FORMAT_MESSAGE,
      });
      continue;
    }
    const hour = Number(hourStr);
    const minute = Number(minuteStr);

    if (hour > 23 || minute > 59) {
      issues.push({
        line: lineNumber,
        text: originalLine,
        reason: 'time-range',
        message: TIME_RANGE_MESSAGE,
      });
      continue;
    }

    const label = labelCapture.replace(/\s+$/, '');

    events.push({
      id: `line-${lineNumber}`,
      line: lineNumber,
      emoji,
      time: { hour, minute },
      label,
    });
  }

  return { events, issues };
}

/** Переводит событие в запись хранилища: {icon, title, time}. */
export function toStoredEvent(event: ScheduleEvent): StoredEvent {
  return { icon: event.emoji, title: event.label, time: formatTime(event.time) };
}

/** Записывает события расписания в JSON-текст для хранилища — массив {icon, title, time}. */
export function serializeSchedule(events: readonly ScheduleEvent[]): string {
  return JSON.stringify(events.map(toStoredEvent));
}

function isStoredEvent(value: unknown): value is StoredEvent {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'icon' in value &&
    typeof value.icon === 'string' &&
    'title' in value &&
    typeof value.title === 'string' &&
    'time' in value &&
    typeof value.time === 'string'
  );
}

/**
 * Читает сохранённое расписание из JSON-текста: массив записей {icon, title, time}.
 * null — если это не массив, например расписание в старом формате (исходный текст).
 * Элементы без строковых полей icon, title, time пропускаются; лишние поля отбрасываются.
 */
export function parseStoredSchedule(text: string): readonly StoredEvent[] | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  }
  catch {
    return null;
  }
  if (!Array.isArray(raw)) {
    return null;
  }
  const entries: readonly unknown[] = raw;
  const events: StoredEvent[] = [];
  for (const entry of entries) {
    if (isStoredEvent(entry)) {
      events.push({ icon: entry.icon, title: entry.title, time: entry.time });
    }
  }
  return events;
}

/** Восстанавливает текст расписания из записей — по строке на запись: «метка ЧЧ:ММ название», без метки — «ЧЧ:ММ название». */
export function scheduleText(events: readonly StoredEvent[]): string {
  return events
    .map((event) => (event.icon === '' ? `${event.time} ${event.title}` : `${event.icon} ${event.time} ${event.title}`))
    .join('\n');
}
