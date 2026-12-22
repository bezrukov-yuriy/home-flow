import { describe, expect, it } from 'vitest';
import { formatRemaining, msUntilNextDay, msUntilNextMinute } from './format';

describe('formatRemaining', () => {
  it('returns "сейчас" for values below one minute', () => {
    expect(formatRemaining(0)).toBe('сейчас');
    expect(formatRemaining(59_999)).toBe('сейчас');
    expect(formatRemaining(-1)).toBe('сейчас');
  });

  it('formats minutes correctly', () => {
    expect(formatRemaining(60_000)).toBe('через 1 мин');
    expect(formatRemaining(3_599_999)).toBe('через 59 мин');
  });

  it('formats hours and minutes correctly', () => {
    expect(formatRemaining(3_600_000)).toBe('через 1ч 0 мин');
    expect(formatRemaining(3_660_000)).toBe('через 1ч 1 мин');
    expect(formatRemaining(16_620_000)).toBe('через 4ч 37 мин');
    expect(formatRemaining(86_400_000)).toBe('через 24ч 0 мин');
  });
});

describe('msUntilNextMinute', () => {
  it('computes ms until next whole minute plus grace', () => {
    const now30 = new Date(2026, 11, 15, 12, 0, 30, 0);
    expect(msUntilNextMinute(now30)).toBe(30_100);

    const now59 = new Date(2026, 11, 15, 12, 0, 59, 950);
    expect(msUntilNextMinute(now59)).toBe(150);

    const now0 = new Date(2026, 11, 15, 12, 0, 0, 0);
    expect(msUntilNextMinute(now0)).toBe(60_100);

    const now10 = new Date(2026, 11, 15, 12, 0, 10, 0);
    expect(msUntilNextMinute(now10, 0)).toBe(50_000);
  });
});

describe('msUntilNextDay', () => {
  it('computes ms until the next local midnight plus grace', () => {
    expect(msUntilNextDay(new Date(2026, 11, 15, 23, 59, 0, 0))).toBe(60_100);
    expect(msUntilNextDay(new Date(2026, 11, 15, 12, 0, 0, 0))).toBe(12 * 3_600_000 + 100);
    expect(msUntilNextDay(new Date(2026, 11, 15, 12, 0, 0, 0), 0)).toBe(12 * 3_600_000);
  });

  it('crosses the end of a month and the end of a year', () => {
    expect(msUntilNextDay(new Date(2026, 11, 31, 23, 0, 0, 0), 0)).toBe(3_600_000);
    expect(msUntilNextDay(new Date(2026, 1, 28, 23, 0, 0, 0), 0)).toBe(3_600_000);
  });
});
