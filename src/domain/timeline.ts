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
