// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createRateLimiter } from './rateLimit.ts';
import type { RateLimiter } from './rateLimit.ts';

const WINDOW_MS = 60_000;

/** Ограничитель с управляемыми часами: время двигает тест. */
function createClockLimiter(max: number): { limiter: RateLimiter; advance(ms: number): void } {
  let time = 1_000_000;
  const limiter = createRateLimiter({ max, windowMs: WINDOW_MS, now: () => time });
  return { limiter, advance: (ms) => (time += ms) };
}

describe('createRateLimiter', () => {
  it('allows max attempts per key within the window and refuses the rest', () => {
    const { limiter } = createClockLimiter(3);

    expect([limiter.allow('a'), limiter.allow('a'), limiter.allow('a')]).toEqual([true, true, true]);
    expect(limiter.allow('a')).toBe(false);
    expect(limiter.allow('a')).toBe(false);
  });

  it('keys are counted independently', () => {
    const { limiter } = createClockLimiter(2);

    expect(limiter.allow('ip|alice')).toBe(true);
    expect(limiter.allow('ip|alice')).toBe(true);
    expect(limiter.allow('ip|alice')).toBe(false);
    expect(limiter.allow('ip|bob')).toBe(true);
    expect(limiter.allow('other-ip|alice')).toBe(true);
  });

  it('after the window has passed the key is allowed again', () => {
    const { limiter, advance } = createClockLimiter(2);

    expect(limiter.allow('a')).toBe(true);
    expect(limiter.allow('a')).toBe(true);
    expect(limiter.allow('a')).toBe(false);
    advance(WINDOW_MS - 1);
    expect(limiter.allow('a')).toBe(false);
    advance(1);
    expect(limiter.allow('a')).toBe(true);
  });

  it('an attempt expires exactly one window after it was made', () => {
    const { limiter, advance } = createClockLimiter(2);

    expect(limiter.allow('a')).toBe(true);
    advance(WINDOW_MS / 2);
    expect(limiter.allow('a')).toBe(true);
    advance(WINDOW_MS / 2);
    // Первая попытка истекла, вторая ещё действует: ровно одна свободная попытка.
    expect(limiter.allow('a')).toBe(true);
    expect(limiter.allow('a')).toBe(false);
  });

  it('retryAfterMs: zero while allowed, the time until the first attempt expires while limited', () => {
    const { limiter, advance } = createClockLimiter(2);

    expect(limiter.retryAfterMs('a')).toBe(0);
    limiter.allow('a');
    limiter.allow('a');
    advance(10_000);
    expect(limiter.allow('a')).toBe(false);
    expect(limiter.retryAfterMs('a')).toBe(50_000);
    advance(49_999);
    expect(limiter.retryAfterMs('a')).toBe(1);
    advance(1);
    expect(limiter.retryAfterMs('a')).toBe(0);
  });

  it('expired keys do not accumulate in memory', () => {
    const { limiter, advance } = createClockLimiter(1);
    for (let i = 0; i < 5000; i += 1) {
      expect(limiter.allow(`ip|user-${i}`)).toBe(true);
    }
    expect(limiter.size()).toBeGreaterThan(0);

    advance(WINDOW_MS);
    expect(limiter.allow('ip|user-0')).toBe(true);
    // Порог очистки пройден: все ключи вне окна удалены, кроме только что использованного.
    expect(limiter.size()).toBe(1);
  });
});
