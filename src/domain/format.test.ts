import { describe, expect, it } from 'vitest';
import { accountInitial, AGO_MAX_DAYS, formatAgo, formatMoment, formatRemaining, msUntilAgoChanges, msUntilNextDay, msUntilNextMinute, plural, splitRemaining } from './format';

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

describe('splitRemaining', () => {
  it('splits "через 22 мин" into lead, value and unit', () => {
    expect(splitRemaining('через 22 мин')).toEqual({ lead: 'через', value: '22', unit: 'мин' });
  });

  it('keeps hours and minutes together in the value: "через 1ч 5 мин"', () => {
    expect(splitRemaining('через 1ч 5 мин')).toEqual({ lead: 'через', value: '1ч 5', unit: 'мин' });
    expect(splitRemaining('через 24ч 0 мин')).toEqual({ lead: 'через', value: '24ч 0', unit: 'мин' });
  });

  it('does not split a single word: "сейчас", an empty string', () => {
    expect(splitRemaining('сейчас')).toBeNull();
    expect(splitRemaining('')).toBeNull();
    expect(splitRemaining('22 мин')).toBeNull();
  });

  it('parts joined with a space give back the text of formatRemaining', () => {
    for (const ms of [0, 59_999, 60_000, 22 * 60_000, 3_600_000, 3_660_000, 16_620_000, 86_400_000]) {
      const text = formatRemaining(ms);
      const parts = splitRemaining(text);
      if (parts === null) {
        expect(text).toBe('сейчас');
        continue;
      }
      expect(`${parts.lead} ${parts.value} ${parts.unit}`).toBe(text);
    }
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

describe('plural', () => {
  it('handles Russian pluralization for minutes', () => {
    expect(plural(1, 'минута', 'минуты', 'минут')).toBe('минута');
    expect(plural(2, 'минута', 'минуты', 'минут')).toBe('минуты');
    expect(plural(5, 'минута', 'минуты', 'минут')).toBe('минут');
    expect(plural(11, 'минута', 'минуты', 'минут')).toBe('минут');
    expect(plural(14, 'минута', 'минуты', 'минут')).toBe('минут');
    expect(plural(21, 'минута', 'минуты', 'минут')).toBe('минута');
    expect(plural(22, 'минута', 'минуты', 'минут')).toBe('минуты');
    expect(plural(25, 'минута', 'минуты', 'минут')).toBe('минут');
    expect(plural(101, 'минута', 'минуты', 'минут')).toBe('минута');
    expect(plural(111, 'минута', 'минуты', 'минут')).toBe('минут');
  });

  it('handles hours pluralization', () => {
    expect(plural(1, 'час', 'часа', 'часов')).toBe('час');
    expect(plural(2, 'час', 'часа', 'часов')).toBe('часа');
    expect(plural(5, 'час', 'часа', 'часов')).toBe('часов');
    expect(plural(21, 'час', 'часа', 'часов')).toBe('час');
  });

  it('handles days pluralization', () => {
    expect(plural(1, 'день', 'дня', 'дней')).toBe('день');
    expect(plural(2, 'день', 'дня', 'дней')).toBe('дня');
    expect(plural(5, 'день', 'дня', 'дней')).toBe('дней');
    expect(plural(21, 'день', 'дня', 'дней')).toBe('день');
  });
});

describe('formatMoment', () => {
  it('same day → "сегодня, ЧЧ:ММ"', () => {
    const now = new Date(2026, 11, 15, 14, 30, 0);
    const at = new Date(2026, 11, 15, 9, 5);
    expect(formatMoment(now, at)).toBe('сегодня, 09:05');
  });

  it('yesterday → "вчера, ЧЧ:ММ"', () => {
    const now = new Date(2026, 11, 15, 3, 0, 0);
    const at = new Date(2026, 11, 14, 22, 30);
    expect(formatMoment(now, at)).toBe('вчера, 22:30');
  });

  it('crosses year boundary: now Jan 1, at Dec 31 of previous year → yesterday', () => {
    const now = new Date(2027, 0, 1, 3, 0, 0);
    const at = new Date(2026, 11, 31, 22, 0);
    expect(formatMoment(now, at)).toBe('вчера, 22:00');
  });

  it('earlier this year → "day MONTH, ЧЧ:ММ"', () => {
    const now = new Date(2026, 11, 15, 14, 0, 0);
    const at = new Date(2026, 11, 5, 10, 30);
    expect(formatMoment(now, at)).toBe('5 декабря, 10:30');
  });

  it('different year → "day MONTH YEAR"', () => {
    const now = new Date(2026, 11, 15, 14, 0, 0);
    const at = new Date(2025, 6, 20, 8, 15);
    expect(formatMoment(now, at)).toBe('20 июля 2025');
  });

  it('future at is handled by calendar rules', () => {
    const now = new Date(2026, 11, 15, 14, 0, 0);
    const tomorrow = new Date(2026, 11, 16, 9, 0);
    // tomorrow is not yesterday relative to now, but is next day — formatMoment uses calendar diff
    // tomorrow's date vs now's date: atDate=16, nowDate=15 → not yesterday (yesterday=14)
    // same month/year → "16 декабря, 09:00"
    expect(formatMoment(now, tomorrow)).toBe('16 декабря, 09:00');
  });
});

describe('formatAgo', () => {
  it('0 seconds → "только что"', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    expect(formatAgo(now, now)).toBe('только что');
  });

  it('59 seconds → "только что"', () => {
    const now = new Date(2026, 11, 15, 12, 0, 59);
    const at = new Date(2026, 11, 15, 12, 0, 0);
    expect(formatAgo(now, at)).toBe('только что');
  });

  it('60 seconds → "1 минуту назад"', () => {
    const now = new Date(2026, 11, 15, 12, 1, 0);
    const at = new Date(2026, 11, 15, 12, 0, 0);
    expect(formatAgo(now, at)).toBe('1 минуту назад');
  });

  it('61 seconds → "1 минуту назад" (floor)', () => {
    const now = new Date(2026, 11, 15, 12, 1, 1);
    const at = new Date(2026, 11, 15, 12, 0, 0);
    expect(formatAgo(now, at)).toBe('1 минуту назад');
  });

  it('5 minutes → "5 минут назад"', () => {
    const now = new Date(2026, 11, 15, 12, 5, 0);
    const at = new Date(2026, 11, 15, 12, 0, 0);
    expect(formatAgo(now, at)).toBe('5 минут назад');
  });

  it('21 minutes → "21 минуту назад"', () => {
    const now = new Date(2026, 11, 15, 13, 21, 0);
    const at = new Date(2026, 11, 15, 13, 0, 0);
    expect(formatAgo(now, at)).toBe('21 минуту назад');
  });

  it('59 minutes 59 seconds → "59 минут назад"', () => {
    const now = new Date(2026, 11, 15, 13, 59, 59);
    const at = new Date(2026, 11, 15, 13, 0, 0);
    expect(formatAgo(now, at)).toBe('59 минут назад');
  });

  it('1 hour → "1 час назад"', () => {
    const now = new Date(2026, 11, 15, 13, 0, 0);
    const at = new Date(2026, 11, 15, 12, 0, 0);
    expect(formatAgo(now, at)).toBe('1 час назад');
  });

  it('2 hours → "2 часа назад"', () => {
    const now = new Date(2026, 11, 15, 14, 0, 0);
    const at = new Date(2026, 11, 15, 12, 0, 0);
    expect(formatAgo(now, at)).toBe('2 часа назад');
  });

  it('21 hours → "21 час назад"', () => {
    const now = new Date(2026, 11, 16, 9, 0, 0);
    const at = new Date(2026, 11, 15, 12, 0, 0);
    expect(formatAgo(now, at)).toBe('21 час назад');
  });

  it('1 day → "1 день назад"', () => {
    const now = new Date(2026, 11, 16, 12, 0, 0);
    const at = new Date(2026, 11, 15, 12, 0, 0);
    expect(formatAgo(now, at)).toBe('1 день назад');
  });

  it('3 days → "3 дня назад"', () => {
    const now = new Date(2026, 11, 18, 12, 0, 0);
    const at = new Date(2026, 11, 15, 12, 0, 0);
    expect(formatAgo(now, at)).toBe('3 дня назад');
  });

  it('7 days − 1 second → "6 дней назад"', () => {
    const now = new Date(2026, 11, 22, 11, 59, 59);
    const at = new Date(2026, 11, 15, 12, 0, 0);
    expect(formatAgo(now, at)).toBe('6 дней назад');
  });

  it('7 days → formatMoment', () => {
    const now = new Date(2026, 11, 22, 12, 0, 0);
    const at = new Date(2026, 11, 15, 12, 0, 0);
    expect(formatAgo(now, at)).toBe(formatMoment(now, at));
  });

  it('negative diff (at in future) → "только что"', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const future = new Date(2026, 11, 15, 12, 0, 30);
    expect(formatAgo(now, future)).toBe('только что');
  });
});

describe('AGO_MAX_DAYS', () => {
  it('equals 7', () => {
    expect(AGO_MAX_DAYS).toBe(7);
  });
});

describe('formatAgo: maxDays boundary', () => {
  it('at = now − 10 days (default maxDays=7) → formatMoment', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const at = new Date(2026, 11, 5, 12, 0, 0);
    expect(formatAgo(now, at)).toBe(formatMoment(now, at));
    expect(formatAgo(now, at)).toBe('5 декабря, 12:00');
  });

  it('at = now − 10 days with maxDays=30 → "10 дней назад"', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const at = new Date(2026, 11, 5, 12, 0, 0);
    expect(formatAgo(now, at, 30)).toBe('10 дней назад');
  });

  it('at = now − 30 суток с maxDays=30 → форматMoment (строго меньше maxDays*86_400_000)', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    // 30 суток ровно: diff === maxDays * 86_400_000 → не строго меньше → formatMoment
    const at30 = new Date(2026, 10, 15, 12, 0, 0);
    expect(formatAgo(now, at30, 30)).toBe(formatMoment(now, at30));
    expect(formatAgo(now, at30, 30)).toBe('15 ноября, 12:00');
  });

  it('at = now − 30 дней − 1 минута с maxDays=30 → formatMoment', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    // 30 суток + 1 минута назад: Nov 14 23:59
    const at30m1 = new Date(2026, 10, 14, 23, 59, 0);
    expect(formatAgo(now, at30m1, 30)).toBe(formatMoment(now, at30m1));
    expect(formatAgo(now, at30m1, 30)).toBe('14 ноября, 23:59');
  });
});

describe('msUntilAgoChanges', () => {
  it('at = now − 30 с → 30_000', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const at = new Date(2026, 11, 15, 11, 59, 30);
    expect(msUntilAgoChanges(now, at)).toBe(30_000);
  });

  it('at = now − 90 с → 30_000', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const at = new Date(2026, 11, 15, 11, 58, 30);
    expect(msUntilAgoChanges(now, at)).toBe(30_000);
  });

  it('at = now − 59 мин → 60_000', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const at = new Date(2026, 11, 15, 11, 1, 0);
    expect(msUntilAgoChanges(now, at)).toBe(60_000);
  });

  it('at = now − 90 мин → 1_800_000', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const at = new Date(2026, 11, 15, 10, 30, 0);
    expect(msUntilAgoChanges(now, at)).toBe(1_800_000);
  });

  it('at = now − 23 ч → 3_600_000', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const at = new Date(2026, 11, 14, 13, 0, 0);
    expect(msUntilAgoChanges(now, at)).toBe(3_600_000);
  });

  it('at = now − 36 ч → 43_200_000', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    // 36 часов назад = Dec 14 00:00
    const at = new Date(2026, 11, 14, 0, 0, 0);
    expect(msUntilAgoChanges(now, at)).toBe(43_200_000);
  });

  it('at = now − 6 суток 23 ч → 3_600_000', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const at = new Date(2026, 11, 9, 13, 0, 0);
    expect(msUntilAgoChanges(now, at)).toBe(3_600_000);
  });

  it('at = now − 7 суток (по умолчанию maxDays=7) → msUntilNextDay', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const at = new Date(2026, 11, 8, 12, 0, 0);
    expect(msUntilAgoChanges(now, at)).toBe(msUntilNextDay(now));
  });

  it('at = now − 7 суток с maxDays=30 → 86_400_000', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const at = new Date(2026, 11, 8, 12, 0, 0);
    expect(msUntilAgoChanges(now, at, 30)).toBe(86_400_000);
  });

  it('at = now − 30 суток с maxDays=30 → formatMoment', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    // 30 суток назад: Nov 15 12:00
    const at30 = new Date(2026, 10, 15, 12, 0, 0);
    expect(formatAgo(now, at30, 30)).toBe(formatMoment(now, at30));
    expect(formatAgo(now, at30, 30)).toBe('15 ноября, 12:00');
  });

  it('at = now − 30 суток с maxDays=30 → msUntilAgoChanges возвращает msUntilNextDay', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const at30 = new Date(2026, 10, 15, 12, 0, 0);
    expect(msUntilAgoChanges(now, at30, 30)).toBe(msUntilNextDay(now));
  });

  it('at в будущем (now + 20 с) → 80_000', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0);
    const at = new Date(2026, 11, 15, 12, 0, 20);
    expect(msUntilAgoChanges(now, at)).toBe(80_000);
  });
});

describe('accountInitial', () => {
  it('первая буква адреса — заглавная', () => {
    expect(accountInitial('alice@example.test')).toBe('A');
  });

  it('кириллица и пробелы по краям', () => {
    expect(accountInitial('  юра@пример.рф ')).toBe('Ю');
  });

  it('пустому адресу — пустая строка', () => {
    expect(accountInitial('')).toBe('');
    expect(accountInitial('   ')).toBe('');
  });
});
