import { describe, expect, it } from 'vitest';
import { formatTime, parseSchedule, parseStoredSchedule, scheduleText, serializeSchedule } from './schedule';
import type { StoredEvent } from './types';

const REAL_SCHEDULE = [
  '🌅   09:00 встать',
  '🚽   09:15 горшок',
  '🍳   09:20 завтрак',
  '🥪   13:30 бутерброд',
  '🛌   13:50 ложимся спать',
  '😴   14:00 засыпаем',
  '⏰   15:00 встаем',
  '🚽   15:20 горшок',
  '🍲   15:30 обед',
  '🚽   18:20 горшок',
  '🍽️   18:30 ужин',
  '🥪   20:30 бутерброд',
  '🧼   21:30 идем умываться',
  '📚   21:45 ложимся читать книги',
  '🌙   22:00 спать',
].join('\n');

describe('parseSchedule', () => {
  it('parses the real 15-line schedule into 15 events with no issues', () => {
    const result = parseSchedule(REAL_SCHEDULE);
    expect(result.events).toHaveLength(15);
    expect(result.issues).toHaveLength(0);

    const first = result.events[0];
    expect(first).toEqual({
      id: 'line-1',
      line: 1,
      emoji: '🌅',
      time: { hour: 9, minute: 0 },
      label: 'встать',
    });

    const eleventh = result.events[10];
    expect(eleventh?.emoji).toBe('🍽️');
    expect(eleventh?.label).toBe('ужин');
  });

  it('accepts a single-digit hour', () => {
    const result = parseSchedule('🌅 9:05 подъём');
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.time).toEqual({ hour: 9, minute: 5 });
    expect(result.issues).toHaveLength(0);
  });

  it('trims a line and strips trailing whitespace from label', () => {
    const result = parseSchedule('   🌅 10:00 подъём   ');
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.label).toBe('подъём');
    expect(result.issues).toHaveLength(0);
  });

  it('accepts tabs and multiple spaces between parts', () => {
    const tabResult = parseSchedule('🌅\t10:00\tзавтрак');
    expect(tabResult.events).toHaveLength(1);
    expect(tabResult.events[0]?.label).toBe('завтрак');

    const multiResult = parseSchedule('🌅   10:00   x');
    expect(multiResult.events).toHaveLength(1);
    expect(multiResult.events[0]?.label).toBe('x');
  });

  it('skips empty and whitespace-only lines silently with correct line numbers', () => {
    const input = ' \n\n🌅 10:00 a\n\n🌙 21:00 b';
    const result = parseSchedule(input);
    expect(result.events).toHaveLength(2);
    expect(result.events[0]?.line).toBe(3);
    expect(result.events[1]?.line).toBe(5);
    expect(result.issues).toHaveLength(0);
  });

  it('handles CRLF line endings', () => {
    const result = parseSchedule('🌅 10:00 a\r\n🌙 21:00 b\r\n');
    expect(result.events).toHaveLength(2);
    expect(result.issues).toHaveLength(0);
  });

  it('accepts a word instead of an emoji', () => {
    const result = parseSchedule('Утро 10:00 подъём');
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.emoji).toBe('Утро');
    expect(result.issues).toHaveLength(0);
  });

  it('accepts a line without a label token: "10:00 завтрак"', () => {
    const result = parseSchedule('10:00 завтрак');
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toEqual({
      id: 'line-1',
      line: 1,
      emoji: '',
      time: { hour: 10, minute: 0 },
      label: 'завтрак',
    });
    expect(result.issues).toHaveLength(0);
  });

  it('a line without a label token keeps leading whitespace, single-digit hour and multiple spaces', () => {
    const result = parseSchedule('   9:05   подъём   ');
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.emoji).toBe('');
    expect(result.events[0]?.time).toEqual({ hour: 9, minute: 5 });
    expect(result.events[0]?.label).toBe('подъём');
    expect(result.issues).toHaveLength(0);
  });

  it('mixes lines with and without a label token and keeps line numbers', () => {
    const input = '🌅 09:00 встать\n09:15 горшок\nУтро 09:20 завтрак';
    const result = parseSchedule(input);
    expect(result.issues).toHaveLength(0);
    expect(result.events.map((event) => [event.line, event.emoji, event.label])).toEqual([
      [1, '🌅', 'встать'],
      [2, '', 'горшок'],
      [3, 'Утро', 'завтрак'],
    ]);
  });

  it('reports missing-label for "09:00" without a label token', () => {
    const result = parseSchedule('09:00');
    expect(result.events).toHaveLength(0);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]).toEqual({
      line: 1,
      text: '09:00',
      reason: 'missing-label',
      message: 'после времени нет названия',
    });
  });

  it('reports time-range for a line without a label token', () => {
    expect(parseSchedule('25:00 x').issues[0]?.reason).toBe('time-range');
    expect(parseSchedule('09:60 x').issues[0]?.reason).toBe('time-range');
  });

  it('reports missing-label for "🌅 10:00"', () => {
    const result = parseSchedule('🌅 10:00');
    expect(result.events).toHaveLength(0);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]).toEqual({
      line: 1,
      text: '🌅 10:00',
      reason: 'missing-label',
      message: 'после времени нет названия',
    });
  });

  it('reports format for invalid inputs', () => {
    const badInputs = ['завтрак', '10:00:00', '-1:00 x', '🌅 9:5 x', '🌅 123:00 x', '🌅 10:00:00 x'];
    for (const input of badInputs) {
      const result = parseSchedule(input);
      expect(result.events).toHaveLength(0);
      expect(result.issues).toHaveLength(1);
      expect(result.issues[0]?.reason).toBe('format');
      expect(result.issues[0]?.text).toBe(input);
    }
  });

  it('reports time-range for out-of-range times', () => {
    const result25 = parseSchedule('🌅 25:00 x');
    expect(result25.events).toHaveLength(0);
    expect(result25.issues).toHaveLength(1);
    expect(result25.issues[0]?.reason).toBe('time-range');

    const result60 = parseSchedule('🌅 09:60 x');
    expect(result60.events).toHaveLength(0);
    expect(result60.issues).toHaveLength(1);
    expect(result60.issues[0]?.reason).toBe('time-range');
  });

  it('handles mixed input with events and issues in correct order', () => {
    const input = '🌅 13:00 обед\n09:00\n😴 14:00 тихий час\n⏰ 30:00 подъём';
    const result = parseSchedule(input);
    expect(result.events).toHaveLength(2);
    expect(result.events[0]?.line).toBe(1);
    expect(result.events[1]?.line).toBe(3);
    expect(result.issues).toHaveLength(2);
    expect(result.issues[0]).toEqual({
      line: 2,
      text: '09:00',
      reason: 'missing-label',
      message: 'после времени нет названия',
    });
    expect(result.issues[1]).toEqual({
      line: 4,
      text: '⏰ 30:00 подъём',
      reason: 'time-range',
      message: 'время должно быть в пределах 00:00–23:59',
    });
  });

  it('returns empty results for empty and whitespace-only strings', () => {
    expect(parseSchedule('')).toEqual({ events: [], issues: [] });
    expect(parseSchedule('   ')).toEqual({ events: [], issues: [] });
  });
});

describe('stored schedule format {icon, title, time}', () => {
  const TEXT = '🌅   09:00 встать\n09:15 горшок\nУтро 9:20 завтрак';
  const WAKE: StoredEvent = { icon: '🌅', title: 'встать', time: '09:00' };
  const POT: StoredEvent = { icon: '', title: 'горшок', time: '09:15' };
  const BREAKFAST: StoredEvent = { icon: 'Утро', title: 'завтрак', time: '09:20' };
  const RECORDS: readonly StoredEvent[] = [WAKE, POT, BREAKFAST];

  it('serializeSchedule writes an array of {icon, title, time} in line order', () => {
    expect(serializeSchedule(parseSchedule(TEXT).events)).toBe(
      JSON.stringify([
        { icon: '🌅', title: 'встать', time: '09:00' },
        { icon: '', title: 'горшок', time: '09:15' },
        { icon: 'Утро', title: 'завтрак', time: '09:20' },
      ]),
    );
    expect(serializeSchedule([])).toBe('[]');
  });

  it('parseStoredSchedule reads the array back', () => {
    expect(parseStoredSchedule(JSON.stringify(RECORDS))).toEqual(RECORDS);
    expect(parseStoredSchedule('[]')).toEqual([]);
  });

  it('parseStoredSchedule returns null for legacy text, non-JSON and JSON that is not an array', () => {
    const values = [TEXT, '', '   ', '{not json', '123', 'null', JSON.stringify(WAKE)];
    for (const value of values) {
      expect(parseStoredSchedule(value)).toBeNull();
    }
  });

  it('parseStoredSchedule skips elements without string icon, title and time; extra fields are dropped', () => {
    const json = JSON.stringify([
      WAKE,
      'строка',
      null,
      7,
      { icon: '🌙', title: 1, time: '21:00' },
      { icon: '🌙', title: 'спать' },
      { icon: 5, title: 'спать', time: '21:00' },
      { icon: '🌙', title: 'спать', time: '22:00', extra: true },
    ]);
    expect(parseStoredSchedule(json)).toEqual([WAKE, { icon: '🌙', title: 'спать', time: '22:00' }]);
  });

  it('scheduleText rebuilds one line per record, with or without the icon', () => {
    expect(scheduleText(RECORDS)).toBe('🌅 09:00 встать\n09:15 горшок\nУтро 09:20 завтрак');
    expect(scheduleText([])).toBe('');
  });

  it('round trip: text → events → storage → text gives normalized text with the same events', () => {
    const events = parseSchedule(TEXT).events;
    const stored = parseStoredSchedule(serializeSchedule(events));
    const rebuilt = scheduleText(stored ?? []);

    expect(rebuilt).toBe('🌅 09:00 встать\n09:15 горшок\nУтро 09:20 завтрак');
    expect(parseSchedule(rebuilt).events).toEqual(events);
  });
});

describe('formatTime', () => {
  it('formats single-digit hour and minute', () => {
    expect(formatTime({ hour: 9, minute: 5 })).toBe('09:05');
  });

  it('formats max time', () => {
    expect(formatTime({ hour: 23, minute: 59 })).toBe('23:59');
  });

  it('formats midnight', () => {
    expect(formatTime({ hour: 0, minute: 0 })).toBe('00:00');
  });
});
