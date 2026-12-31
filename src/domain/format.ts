/** Форматирует оставшееся время в читаемую строку. */
export function formatRemaining(remainingMs: number): string {
  if (remainingMs < 60_000) {
    return 'сейчас';
  }

  if (remainingMs < 3_600_000) {
    const m = Math.floor(remainingMs / 60_000);
    return `через ${m} мин`;
  }

  const h = Math.floor(remainingMs / 3_600_000);
  const m = Math.floor((remainingMs % 3_600_000) / 60_000);
  return `через ${h}ч ${m} мин`;
}

/** Части текста отсчёта для крупной цифры в карточке ближайшего события. */
export interface RemainingParts {
  /** Первое слово — «через». */
  readonly lead: string;
  /** Число — крупно: «22», а с часами «1ч 5». */
  readonly value: string;
  /** Последнее слово — единица: «мин». */
  readonly unit: string;
}

/**
 * Делит текст formatRemaining на части: первое слово, середина и последнее слово —
 * «через 22 мин» → { lead: 'через', value: '22', unit: 'мин' },
 * «через 1ч 5 мин» → { lead: 'через', value: '1ч 5', unit: 'мин' }.
 * Одно слово («сейчас») не делится — null; части, соединённые пробелом, дают исходный текст.
 */
export function splitRemaining(text: string): RemainingParts | null {
  const [lead, ...rest] = text.split(' ');
  const unit = rest.pop();
  if (lead === undefined || unit === undefined || rest.length === 0) {
    return null;
  }
  return { lead, value: rest.join(' '), unit };
}

/** Вычисляет миллисекунды до следующей целой минуты плюс graceMs. */
export function msUntilNextMinute(now: Date, graceMs = 100): number {
  return 60_000 - (now.getTime() % 60_000) + graceMs;
}

/** Вычисляет миллисекунды до ближайшей полуночи по местному времени плюс graceMs. */
export function msUntilNextDay(now: Date, graceMs = 100): number {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return midnight.getTime() - now.getTime() + graceMs;
}

/** Названия месяцев в родительном падеже для formatMoment. */
const MONTH_GENITIVE = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];

/**
 * Слово во множественном числе по числу:
 * plural(1, 'минута', 'минуты', 'минут') → 'минута',
 * plural(3, …) → 'минуты', plural(11, …) → 'минут'.
 */
export function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) {
    return one;
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return few;
  }
  return many;
}

/**
 * Момент времени для показа рядом с «сегодня/вчера»:
 * «сегодня, 14:05», «вчера, 21:10», «29 декабря, 14:05», «29 декабря 2025».
 */
export function formatMoment(now: Date, at: Date): string {
  const nowDate = now.getDate();
  const nowMonth = now.getMonth();
  const nowYear = now.getFullYear();

  const atDate = at.getDate();
  const atMonth = at.getMonth();
  const atYear = at.getFullYear();

  const hh = String(at.getHours()).padStart(2, '0');
  const mm = String(at.getMinutes()).padStart(2, '0');
  const timeStr = `${hh}:${mm}`;

  // Проверяем, является ли at вчерашним днём по календарю.
  const yesterday = new Date(nowYear, nowMonth, nowDate - 1);
  const isYesterday = atYear === yesterday.getFullYear() &&
    atMonth === yesterday.getMonth() &&
    atDate === yesterday.getDate();

  if (atYear === nowYear && atMonth === nowMonth && atDate === nowDate) {
    return `сегодня, ${timeStr}`;
  }

  if (isYesterday) {
    return `вчера, ${timeStr}`;
  }

  if (atYear === nowYear) {
    return `${atDate} ${MONTH_GENITIVE[atMonth]}, ${timeStr}`;
  }

  return `${atDate} ${MONTH_GENITIVE[atMonth]} ${atYear}`;
}

/** По умолчанию formatAgo считает днями не дольше недели; старше показывает дату (formatMoment). */
export const AGO_MAX_DAYS = 7;

/**
 * Сколько прошло от at до now: «только что», «5 минут назад», «2 часа назад», «3 дня назад»;
 * дольше maxDays суток (по умолчанию — неделя) — formatMoment.
 */
export function formatAgo(now: Date, at: Date, maxDays = AGO_MAX_DAYS): string {
  const diff = now.getTime() - at.getTime();

  if (diff < 60_000) {
    // Включая отрицательную разницу (at в будущем).
    return 'только что';
  }

  if (diff < 3_600_000) {
    const minutes = Math.floor(diff / 60_000);
    return `${minutes} ${plural(minutes, 'минуту', 'минуты', 'минут')} назад`;
  }

  if (diff < 86_400_000) {
    const hours = Math.floor(diff / 3_600_000);
    return `${hours} ${plural(hours, 'час', 'часа', 'часов')} назад`;
  }

  if (diff < maxDays * 86_400_000) {
    const days = Math.floor(diff / 86_400_000);
    return `${days} ${plural(days, 'день', 'дня', 'дней')} назад`;
  }

  return formatMoment(now, at);
}

/**
 * Сколько миллисекунд осталось до смены текста formatAgo(now, at, maxDays): конец «только что»,
 * следующая минута, час или сутки возраста; когда показывается дата (formatMoment) — до полуночи.
 * Текст меняется на границах, кратных единице измерения, от момента at.
 */
export function msUntilAgoChanges(now: Date, at: Date, maxDays = AGO_MAX_DAYS): number {
  const diff = now.getTime() - at.getTime();

  if (diff < 60_000) {
    // В том числе пока at в будущем: «только что» сменится через минуту после at.
    return 60_000 - diff;
  }

  if (diff >= maxDays * 86_400_000) {
    return msUntilNextDay(now);
  }

  let step = 60_000;
  if (diff >= 86_400_000) {
    step = 86_400_000;
  }
  else if (diff >= 3_600_000) {
    step = 3_600_000;
  }
  return step - (diff % step);
}

/**
 * Первая буква адреса email — значок аккаунта (аватар) в верхней строке:
 * accountInitial('alice@example.test') → 'A', accountInitial('юра@пример.рф') → 'Ю';
 * пустому адресу отвечает пустая строка.
 */
export function accountInitial(email: string): string {
  const first = [...email.trim()][0];
  return first === undefined ? '' : first.toLocaleUpperCase('ru-RU');
}
