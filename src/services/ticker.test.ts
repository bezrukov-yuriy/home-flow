import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ticker } from './ticker';
import { createTicker } from './ticker';

describe('createTicker', () => {
  let ticker: Ticker;

  beforeEach(() => {
    vi.useFakeTimers();
    ticker = createTicker();
  });

  afterEach(() => {
    vi.useRealTimers();
    ticker.cancel();
  });

  it('callback is not called before the delay and is called exactly once after', () => {
    const fn = vi.fn();
    ticker.schedule(fn, 500);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(499);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('a second schedule before the first fires: only the second callback fires', () => {
    const first = vi.fn();
    const second = vi.fn();
    ticker.schedule(first, 500);
    ticker.schedule(second, 300);
    vi.advanceTimersByTime(500);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('cancel prevents the callback', () => {
    const fn = vi.fn();
    ticker.schedule(fn, 500);
    ticker.cancel();
    vi.advanceTimersByTime(500);
    expect(fn).not.toHaveBeenCalled();
  });

  it('cancel with nothing scheduled does not throw', () => {
    expect(() => ticker.cancel()).not.toThrow();
  });
});
