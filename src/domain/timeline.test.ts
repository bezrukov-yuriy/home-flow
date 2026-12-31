import { describe, expect, it } from 'vitest';
import { buildTimeline, splitTimeline, STARTED_WINDOW_MS, nextIntervalProgress, startedEvent, startedMessage } from './timeline';
import type { ScheduleEvent, TimelineEntry } from './types';

function makeEvent(line: number, hour: number, minute: number): ScheduleEvent {
  return {
    id: `line-${line}`,
    line,
    emoji: '🌅',
    time: { hour, minute },
    label: 'event',
  };
}

describe('buildTimeline', () => {
  it('orders upcoming events by time and drops the events that already passed', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const events = [makeEvent(1, 9, 0), makeEvent(2, 13, 0), makeEvent(3, 21, 0)];
    const timeline = buildTimeline(events, now);

    expect(timeline.entries).toHaveLength(2);

    const first = timeline.entries[0] as TimelineEntry;
    expect(first.event.line).toBe(2);
    expect(first.isNext).toBe(true);
    expect(first.remainingMs).toBe(3_600_000);

    const second = timeline.entries[1] as TimelineEntry;
    expect(second.event.line).toBe(3);
    expect(second.at.getTime()).toBe(new Date(2026, 11, 15, 21, 0, 0).getTime());
    expect(second.isNext).toBe(false);

    expect(timeline.next?.event.line).toBe(2);
  });

  it('returns empty timeline for no events', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const timeline = buildTimeline([], now);
    expect(timeline.entries).toHaveLength(0);
    expect(timeline.next).toBeNull();
  });

  it('returns empty timeline with next === null when every event has passed', () => {
    const now = new Date(2026, 11, 15, 21, 30, 0);
    const events = [makeEvent(1, 9, 0), makeEvent(2, 13, 0)];
    const timeline = buildTimeline(events, now);

    expect(timeline.entries).toHaveLength(0);
    expect(timeline.next).toBeNull();
  });

  it('does not move past events to tomorrow: only today events are shown before midnight', () => {
    const now = new Date(2026, 11, 15, 23, 30, 0);
    const events = [makeEvent(1, 23, 45), makeEvent(2, 0, 15)];
    const timeline = buildTimeline(events, now);

    expect(timeline.entries).toHaveLength(1);

    const first = timeline.entries[0] as TimelineEntry;
    expect(first.event.line).toBe(1);
    expect(first.isNext).toBe(true);
    expect(first.remainingMs).toBe(900_000);
  });

  it('is empty after the last event of the day until midnight', () => {
    const now = new Date(2026, 11, 15, 23, 50, 0);
    const events = [makeEvent(1, 23, 45), makeEvent(2, 0, 15)];
    const timeline = buildTimeline(events, now);

    expect(timeline.entries).toHaveLength(0);
    expect(timeline.next).toBeNull();
  });

  it('at midnight the whole schedule becomes upcoming again', () => {
    const now = new Date(2026, 11, 16, 0, 0, 0);
    const events = [makeEvent(1, 23, 45), makeEvent(2, 0, 15), makeEvent(3, 0, 0)];
    const timeline = buildTimeline(events, now);

    expect(timeline.entries.map((entry) => entry.event.line)).toEqual([3, 2, 1]);

    const first = timeline.entries[0] as TimelineEntry;
    expect(first.isNext).toBe(true);
    expect(first.remainingMs).toBe(0);
  });

  it('is empty one millisecond after the event time', () => {
    const events = [makeEvent(1, 12, 0)];
    const timeline = buildTimeline(events, new Date(2026, 11, 15, 12, 0, 0, 1));

    expect(timeline.entries).toHaveLength(0);
    expect(timeline.next).toBeNull();
  });

  it('keeps input order for equal times', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const events = [makeEvent(2, 14, 0), makeEvent(1, 14, 0)];
    const timeline = buildTimeline(events, now);

    const first = timeline.entries[0] as TimelineEntry;
    const second = timeline.entries[1] as TimelineEntry;
    expect(first.event.line).toBe(1);
    expect(first.isNext).toBe(true);
    expect(second.event.line).toBe(2);
    expect(second.isNext).toBe(false);
  });

  it('handles event time exactly equal to now', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const events = [makeEvent(1, 12, 0)];
    const timeline = buildTimeline(events, now);

    const entry = timeline.entries[0] as TimelineEntry;
    expect(entry.at.getTime()).toBe(now.getTime());
    expect(entry.remainingMs).toBe(0);
    expect(entry.isNext).toBe(true);
  });

  it('does not mutate the input array', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const events: ScheduleEvent[] = [makeEvent(1, 9, 0), makeEvent(2, 13, 0)];
    const firstLine = events[0]!.line;
    const secondLine = events[1]!.line;
    buildTimeline(events, now);
    expect(events[0]!.line).toBe(firstLine);
    expect(events[1]!.line).toBe(secondLine);
  });

  it('works with a frozen array', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const events = Object.freeze([makeEvent(1, 13, 0)]);
    const timeline = buildTimeline(events, now);
    expect(timeline.entries).toHaveLength(1);
    const entry = timeline.entries[0] as TimelineEntry;
    expect(entry.isNext).toBe(true);
  });

  it('every at has zero seconds and zero milliseconds', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const events = [makeEvent(1, 9, 0), makeEvent(2, 13, 0), makeEvent(3, 21, 0)];
    const timeline = buildTimeline(events, now);

    for (const entry of timeline.entries) {
      const e = entry as TimelineEntry;
      expect(e.at.getSeconds()).toBe(0);
      expect(e.at.getMilliseconds()).toBe(0);
    }
  });
});

describe('startedEvent', () => {
  const morning = new Date(2026, 11, 15, 8, 59, 0);
  const next = buildTimeline([makeEvent(1, 9, 0)], morning).next;

  it('reports the event that was next once its time has come', () => {
    // Отрисовка на границе минуты приходит со запасом 100 мс после наступления.
    const started = startedEvent(next, new Date(2026, 11, 15, 9, 0, 0, 100));

    expect(started?.id).toBe('line-1');
    expect(started?.label).toBe('event');
  });

  it('reports nothing while the event is still ahead', () => {
    expect(startedEvent(next, morning)).toBeNull();
    expect(startedEvent(next, new Date(2026, 11, 15, 8, 59, 59, 999))).toBeNull();
  });

  it('reports nothing when there was no next event', () => {
    expect(startedEvent(null, new Date(2026, 11, 15, 9, 0, 0, 100))).toBeNull();
  });

  it('reports nothing when the event started long ago: the page slept past the window', () => {
    expect(startedEvent(next, new Date(2026, 11, 15, 9, 1, 59, 999))).not.toBeNull();
    expect(startedEvent(next, new Date(2026, 11, 15, 9, 2, 0, 0))).toBeNull();
    expect(startedEvent(next, new Date(2026, 11, 15, 12, 0, 0))).toBeNull();
  });

  it('the window is two minutes', () => {
    expect(STARTED_WINDOW_MS).toBe(120_000);
  });
});

describe('startedMessage', () => {
  it('names the event', () => {
    expect(startedMessage({ ...makeEvent(1, 9, 0), label: 'встать' })).toBe('Началось: встать');
  });
});

describe('splitTimeline', () => {
  it('splits the day into upcoming events and past ones; the upcoming part equals buildTimeline', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const events = [makeEvent(1, 9, 0), makeEvent(2, 13, 0), makeEvent(3, 21, 0)];

    const split = splitTimeline(events, now);

    expect(split.upcoming).toEqual(buildTimeline(events, now));
    expect(split.upcoming.entries.map((entry) => entry.event.line)).toEqual([2, 3]);
    expect(split.past.map((entry) => entry.event.line)).toEqual([1]);
    expect(split.past[0]?.at.getTime()).toBe(new Date(2026, 11, 15, 9, 0, 0).getTime());
  });

  it('lists past events from the most recent to the earliest; the same-time events keep the line order', () => {
    const now = new Date(2026, 11, 15, 15, 0, 0);
    const events = [makeEvent(1, 8, 0), makeEvent(2, 14, 0), makeEvent(3, 9, 30), makeEvent(4, 14, 0), makeEvent(5, 18, 0)];

    const split = splitTimeline(events, now);

    expect(split.past.map((entry) => entry.event.line)).toEqual([2, 4, 3, 1]);
    expect(split.upcoming.entries.map((entry) => entry.event.line)).toEqual([5]);
  });

  it('in the morning nothing is past; after the last event everything is past and the upcoming list is empty', () => {
    const events = [makeEvent(1, 9, 0), makeEvent(2, 13, 0)];

    expect(splitTimeline(events, new Date(2026, 11, 15, 6, 0, 0)).past).toEqual([]);

    const evening = splitTimeline(events, new Date(2026, 11, 15, 21, 0, 0));
    expect(evening.upcoming).toEqual({ entries: [], next: null });
    expect(evening.past.map((entry) => entry.event.line)).toEqual([2, 1]);
  });

  it('an event that has just begun is still upcoming, not past', () => {
    const events = [makeEvent(1, 9, 0)];

    const split = splitTimeline(events, new Date(2026, 11, 15, 9, 0, 0, 0));

    expect(split.upcoming.entries.length).toBe(1);
    expect(split.past).toEqual([]);
  });

  it('does not change the events array', () => {
    const events = [makeEvent(1, 9, 0)];
    splitTimeline(events, new Date(2026, 11, 15, 12));
    expect(events.length).toBe(1);
  });
});

describe('nextIntervalProgress', () => {
  it('is the share of the way from the previous event of the day to the next one', () => {
    const now = new Date(2026, 11, 15, 11, 0, 0);
    const split = splitTimeline([makeEvent(1, 9, 0), makeEvent(2, 13, 0)], now);

    const next = split.upcoming.entries[0] as TimelineEntry;

    expect(nextIntervalProgress(next, split.past[0])).toBe(0.5);
    // Полдень 12:00 — три четверти пути от 09:00 до 13:00.
    const later = splitTimeline([makeEvent(1, 9, 0), makeEvent(2, 13, 0)], new Date(2026, 11, 15, 12, 0, 0));
    expect(nextIntervalProgress(later.upcoming.entries[0] as TimelineEntry, later.past[0])).toBe(0.75);
  });

  it('starts the interval at midnight when nothing has passed yet today', () => {
    const now = new Date(2026, 11, 15, 6, 30, 0);
    const split = splitTimeline([makeEvent(1, 13, 0)], now);

    expect(split.past).toEqual([]);
    expect(nextIntervalProgress(split.upcoming.entries[0] as TimelineEntry, split.past[0])).toBe(0.5);
  });

  it('is 0 right after the previous event and 1 when the next event has come', () => {
    const events = [makeEvent(1, 9, 0), makeEvent(2, 13, 0)];

    const justAfter = splitTimeline(events, new Date(2026, 11, 15, 9, 0, 30));
    expect(nextIntervalProgress(justAfter.upcoming.entries[0] as TimelineEntry, justAfter.past[0]))
      .toBeCloseTo(30_000 / (4 * 3_600_000), 10);

    const arrived = splitTimeline(events, new Date(2026, 11, 15, 13, 0, 0));
    expect(arrived.upcoming.entries[0]?.isNext).toBe(true);
    expect(nextIntervalProgress(arrived.upcoming.entries[0] as TimelineEntry, arrived.past[0])).toBe(1);
  });

  it('never leaves 0..1: a zero-length interval counts as passed, an overslept one as just begun', () => {
    const at = new Date(2026, 11, 15, 12, 0, 0);
    const event = makeEvent(1, 12, 0);
    const sameTime: TimelineEntry = { event, at, remainingMs: 60_000, isNext: true };
    expect(nextIntervalProgress(sameTime, { event: makeEvent(2, 12, 0), at })).toBe(1);

    const overslept: TimelineEntry = { event, at, remainingMs: 2 * 3_600_000, isNext: true };
    const anHourBefore = new Date(2026, 11, 15, 11, 0, 0);
    expect(nextIntervalProgress(overslept, { event: makeEvent(3, 11, 0), at: anHourBefore })).toBe(0);
  });
});
