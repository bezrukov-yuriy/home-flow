import { describe, expect, it } from 'vitest';
import { buildTimeline } from './timeline';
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
