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

/** Пользователь аккаунта: сведения о нём, которые нужны приложению. */
export interface AuthUser {
  /** Устойчивый идентификатор пользователя в сервисе авторизации. */
  readonly id: string;
  readonly email: string;
}

/**
 * Почему выполнен выход: «Выйти» выбрал сам пользователь ('sign-out'), либо сессию отверг
 * сервер ('rejected') — ответом 401 на запрос с токеном, в том числе на фоновую проверку
 * сохранённой сессии. Выход по решению пользователя окно входа не открывает, отвергнутая
 * сервером сессия — открывает: пользователь считал себя вошедшим.
 */
export type SignOutReason = 'sign-out' | 'rejected';

/**
 * Событие авторизации: вход, выход, переход по ссылке восстановления пароля, обновление токена,
 * сервер недоступен при фоновой проверке сессии (нет сети или сбой 5xx): сессия сохраняется,
 * проверка повторяется; событие приходит один раз на период недоступности, а не на каждом повторе.
 */
export interface AuthEvent {
  readonly type: 'signed-in' | 'signed-out' | 'password-recovery' | 'token-refreshed' | 'server-unavailable';
  /** Пользователь, к которому относится событие; null — при выходе. */
  readonly user: AuthUser | null;
  /** Только у signed-out: кто его выполнил — пользователь или сервер. */
  readonly reason?: SignOutReason;
}

/** Статус синхронизации данных браузера с облаком. */
export type SyncStatus =
  /** Нечего отправлять: пользователь не вошёл или данные не менялись. */
  | 'idle'
  /** Изменения ждут отложенного сохранения или сохраняются прямо сейчас. */
  | 'syncing'
  /** Последнее сохранение удалось. */
  | 'synced'
  /** Последнее сохранение не удалось. */
  | 'error'
  /** Последнее сохранение не удалось: сервер недоступен, нет сети. */
  | 'offline';

/**
 * Ошибка внешнего сервиса в терминах приложения — то, что сервис сообщает о неудаче.
 * Код и текст приходят из сервиса как есть; приложение переводит их на русский язык (domain/auth.ts).
 */
export interface ServiceError {
  /** Код ошибки сервиса (например, 'invalid_credentials') или null, если кода нет. */
  readonly code: string | null;
  /** Текст ошибки на языке сервиса или null, если текста нет. */
  readonly message: string | null;
  /** true — запрос не дошёл до сервера: нет сети. */
  readonly network: boolean;
  /** Статус HTTP-ответа с ошибкой; отсутствует, если ответа не было (нет сети) или ошибка пришла не из HTTP. */
  readonly status?: number;
}

/** Код ошибки, когда сервер ответил страницей вместо JSON — например, туннель tuna показал страницу подтверждения. */
export const NOT_API_RESPONSE_CODE = 'not_api_response';

/** Успешный ответ внешнего сервиса: неудачи возвращаются результатом, а не исключением. */
export interface ServiceSuccess {
  readonly ok: true;
}

/** Неудачный ответ внешнего сервиса. */
export interface ServiceFailure {
  readonly ok: false;
  readonly error: ServiceError;
}
