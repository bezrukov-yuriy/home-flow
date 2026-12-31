import type { ScheduleEvent, Timeline, TimelineEntry } from './types';

interface MutableTimelineEntry extends Omit<TimelineEntry, 'isNext'> {
  isNext: boolean;
}

/**
 * Строит упорядоченный таймлайн событий до конца текущих суток.
 *
 * Событие, время которого уже прошло, в таймлайн не входит: расписание
 * показывается только до 00:00 и на завтра не переносится.
 */
export function buildTimeline(events: readonly ScheduleEvent[], now: Date): Timeline {
  const entries: MutableTimelineEntry[] = [];

  for (const event of events) {
    const at = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      event.time.hour,
      event.time.minute,
      0,
      0,
    );

    if (at.getTime() < now.getTime()) {
      continue;
    }

    const remainingMs = at.getTime() - now.getTime();

    entries.push({ event, at, remainingMs, isNext: false });
  }

  entries.sort((a, b) => {
    const timeDiff = a.at.getTime() - b.at.getTime();
    if (timeDiff !== 0) return timeDiff;
    return a.event.line - b.event.line;
  });

  const firstEntry = entries[0];
  if (firstEntry !== undefined) {
    firstEntry.isNext = true;
  }

  const resultEntries: TimelineEntry[] = entries.map((e) => ({
    event: e.event,
    at: e.at,
    remainingMs: e.remainingMs,
    isNext: e.isNext,
  }));

  const nextEntry = resultEntries[0];
  return { entries: resultEntries, next: nextEntry ?? null };
}

/** Событие сегодняшнего дня, время которого уже прошло. */
export interface PastEvent {
  readonly event: ScheduleEvent;
  /** Момент наступления сегодня. */
  readonly at: Date;
}

/** Расписание сегодняшнего дня, разделённое на будущее и прошлое. */
export interface SplitTimeline {
  /** События от текущего момента до конца суток — как buildTimeline. */
  readonly upcoming: Timeline;
  /** Сегодняшние события, время которых уже прошло, — от недавних к давним: только что закончившееся — первым. */
  readonly past: readonly PastEvent[];
}

/**
 * Делит события сегодняшнего дня на будущие (до конца суток) и прошедшие: прошедшие
 * больше не выпадают из расписания молча — они уходят в свёрнутый блок «Прошедшие сегодня».
 * События на завтра не переносятся.
 */
export function splitTimeline(events: readonly ScheduleEvent[], now: Date): SplitTimeline {
  const upcoming: ScheduleEvent[] = [];
  const past: PastEvent[] = [];

  for (const event of events) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), event.time.hour, event.time.minute, 0, 0);
    if (at.getTime() < now.getTime()) {
      past.push({ event, at });
    }
    else {
      upcoming.push(event);
    }
  }

  past.sort((a, b) => {
    const timeDiff = b.at.getTime() - a.at.getTime();
    if (timeDiff !== 0) return timeDiff;
    return a.event.line - b.event.line;
  });

  return { upcoming: buildTimeline(upcoming, now), past };
}

/**
 * Насколько позднее своего времени событие ещё объявляется начавшимся. Отрисовка на границе
 * минуты приходит с запасом TICK_GRACE_MS, а фоновая вкладка может опоздать на минуту;
 * позже (страница долго спала) событие уже не объявляется.
 */
export const STARTED_WINDOW_MS = 120_000;

/**
 * Событие, начавшееся между двумя отрисовками: на прошлой отрисовке оно было ближайшим
 * (`next`), а теперь его время пришло. null — ничего не началось: ближайшего не было
 * или его время ещё не наступило.
 */
export function startedEvent(previousNext: TimelineEntry | null, now: Date): ScheduleEvent | null {
  if (previousNext === null) {
    return null;
  }
  const elapsedMs = now.getTime() - previousNext.at.getTime();
  if (elapsedMs < 0 || elapsedMs >= STARTED_WINDOW_MS) {
    return null;
  }
  return previousNext.event;
}

/** Сообщение о начале события — для тоста и программ чтения с экрана. */
export function startedMessage(event: ScheduleEvent): string {
  return `Началось: ${event.label}`;
}

/**
 * Доля интервала до ближайшего события, которая уже прошла, — от 0 до 1: кольцо-циферблат
 * в карточке ближайшего события. Интервал начинается в момент предыдущего события дня
 * (самого недавнего из прошедших — `splitTimeline().past[0]`), а если сегодня ничего
 * ещё не прошло — в полночь. Момент «сейчас» выводится из самой записи: `at` минус `remainingMs`.
 */
export function nextIntervalProgress(next: TimelineEntry, previous: PastEvent | undefined): number {
  const end = next.at.getTime();
  const start = previous === undefined
    ? new Date(next.at.getFullYear(), next.at.getMonth(), next.at.getDate()).getTime()
    : previous.at.getTime();
  const total = end - start;
  if (total <= 0) {
    return 1;
  }
  const elapsed = total - next.remainingMs;
  return Math.min(1, Math.max(0, elapsed / total));
}
