/** Время события в сутках. Значения гарантированно валидны: час 0–23, минута 0–59. */
export interface TimeOfDay {
  readonly hour: number;
  readonly minute: number;
}

/** Одно событие, распознанное в одной строке текста расписания. */
export interface ScheduleEvent {
  /** Устойчивый идентификатор — номер строки, в которой найдено событие. */
  readonly id: string;
  /** Номер строки в исходном тексте, начиная с 1. */
  readonly line: number;
  /**
   * Первый токен строки, если строка не начинается со времени: обычно эмодзи,
   * но может быть любым словом. Пустая строка, если метки нет.
   */
  readonly emoji: string;
  readonly time: TimeOfDay;
  /** Название события — весь текст после времени. */
  readonly label: string;
}

/** Запись расписания в хранилище — одна распознанная строка. */
export interface StoredEvent {
  /** Метка строки: обычно эмодзи; пустая строка, если метки нет. */
  readonly icon: string;
  /** Название события. */
  readonly title: string;
  /** Время в формате «ЧЧ:ММ». */
  readonly time: string;
}

/** Почему строка не превратилась в событие. */
export type IssueReason =
  /** Строка не похожа на «[метка] ЧЧ:ММ название». */
  | 'format'
  /** После времени нет названия. */
  | 'missing-label'
  /** Час больше 23 или минута больше 59. */
  | 'time-range';

/** Строка, которая не превратилась в событие. */
export interface ParseIssue {
  /** Номер строки в исходном тексте, начиная с 1. */
  readonly line: number;
  /** Текст строки без изменений. */
  readonly text: string;
  readonly reason: IssueReason;
  /** Готовое сообщение для показа пользователю. */
  readonly message: string;
}

/** Результат разбора текста расписания. */
export interface ParseResult {
  /** События в порядке строк исходного текста. */
  readonly events: readonly ScheduleEvent[];
  /** Проблемные строки в порядке их следования в тексте. */
  readonly issues: readonly ParseIssue[];
}

/** Событие вместе с вычисленным моментом наступления. */
export interface TimelineEntry {
  readonly event: ScheduleEvent;
  /** Момент наступления события сегодня. */
  readonly at: Date;
  /** Сколько миллисекунд осталось до события; не отрицательно. */
  readonly remainingMs: number;
  /** true только у ближайшего события. */
  readonly isNext: boolean;
}

/** Расписание до конца текущих суток, упорядоченное от текущего момента вперёд. */
export interface Timeline {
  /** Записи в порядке наступления; первая — ближайшая. Прошедшие события не входят. */
  readonly entries: readonly TimelineEntry[];
  /** Ближайшее событие или null, если до конца суток событий нет. */
  readonly next: TimelineEntry | null;
}
