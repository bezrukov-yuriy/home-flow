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

/** Вычисляет миллисекунды до следующей целой минуты плюс graceMs. */
export function msUntilNextMinute(now: Date, graceMs = 100): number {
  return 60_000 - (now.getTime() % 60_000) + graceMs;
}

/** Вычисляет миллисекунды до ближайшей полуночи по местному времени плюс graceMs. */
export function msUntilNextDay(now: Date, graceMs = 100): number {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return midnight.getTime() - now.getTime() + graceMs;
}
