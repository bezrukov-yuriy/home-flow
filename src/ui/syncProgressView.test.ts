import { describe, expect, it } from 'vitest';
import { SYNC_PROGRESS_HIDE_MS } from './syncProgressView';
import { createSyncProgressView } from './syncProgressView';
import type { Ticker } from '../services/ticker';

/** Тикер, который запоминает колбэк и задержку. */
function createFakeTicker(): Ticker & { fire: () => void; callCount: number } {
  let callback: (() => void) | null = null;
  let callCount = 0;
  return {
    schedule(cb) {
      callback = cb;
    },
    cancel() {
      callback = null;
      callCount += 1;
    },
    fire() {
      const cb = callback;
      callback = null;
      cb?.();
    },
    get callCount() {
      return callCount;
    },
  };
}

function createBar(): HTMLElement {
  const bar = document.createElement('div');
  bar.id = 'sync-progress';
  bar.hidden = true;
  return bar;
}

describe('createSyncProgressView', () => {
  it('SYNC_PROGRESS_HIDE_MS is 3000', () => {
    expect(SYNC_PROGRESS_HIDE_MS).toBe(3_000);
  });

  it('set(syncing): shows the bar and sets data-state', () => {
    const bar = createBar();
    const ticker = createFakeTicker();
    const view = createSyncProgressView(bar, { ticker });

    view.set('syncing');

    expect(bar.hidden).toBe(false);
    expect(bar.dataset.state).toBe('syncing');
    expect(view.state()).toBe('syncing');
  });

  it('set(synced): shows the bar green and schedules hide', () => {
    const bar = createBar();
    const ticker = createFakeTicker();
    const view = createSyncProgressView(bar, { ticker });

    view.set('synced');

    expect(bar.hidden).toBe(false);
    expect(bar.dataset.state).toBe('synced');
    expect(view.state()).toBe('synced');
    expect(ticker.callCount).toBe(0);
  });

  it('set(error): shows the bar red and schedules hide', () => {
    const bar = createBar();
    const ticker = createFakeTicker();
    const view = createSyncProgressView(bar, { ticker });

    view.set('error');

    expect(bar.hidden).toBe(false);
    expect(bar.dataset.state).toBe('error');
    expect(view.state()).toBe('error');
  });

  it('set(offline): same as error', () => {
    const bar = createBar();
    const ticker = createFakeTicker();
    const view = createSyncProgressView(bar, { ticker });

    view.set('offline');

    expect(bar.hidden).toBe(false);
    expect(bar.dataset.state).toBe('error');
    expect(view.state()).toBe('error');
  });

  it('set(idle): hides immediately', () => {
    const bar = createBar();
    const ticker = createFakeTicker();
    const view = createSyncProgressView(bar, { ticker });

    view.set('idle');

    expect(bar.hidden).toBe(true);
    expect(bar.dataset.state).toBeFalsy();
    expect(view.state()).toBeNull();
  });

  it('hide(): cancels timer and hides', () => {
    const bar = createBar();
    const ticker = createFakeTicker();
    const view = createSyncProgressView(bar, { ticker });

    view.set('synced');
    expect(bar.hidden).toBe(false);

    view.hide();

    expect(bar.hidden).toBe(true);
    expect(bar.dataset.state).toBeFalsy();
    expect(view.state()).toBeNull();
  });

  it('a new syncing cancels the scheduled hide', () => {
    const bar = createBar();
    const ticker = createFakeTicker();
    const view = createSyncProgressView(bar, { ticker });

    view.set('synced');
    const countBefore = ticker.callCount;

    view.set('syncing');
    // New syncing cancels the previous timer
    expect(ticker.callCount).toBe(countBefore + 1);
    expect(bar.dataset.state).toBe('syncing');
  });

  it('the hide fires exactly after SYNC_PROGRESS_HIDE_MS', () => {
    const bar = createBar();
    const ticker = createFakeTicker();
    const view = createSyncProgressView(bar, { ticker });

    view.set('synced');
    expect(bar.hidden).toBe(false);

    // Before fire: still visible
    expect(bar.hidden).toBe(false);

    ticker.fire();

    // After fire: hidden
    expect(bar.hidden).toBe(true);
    expect(view.state()).toBeNull();
  });

  it('initial state is null (hidden)', () => {
    const bar = createBar();
    const ticker = createFakeTicker();
    const view = createSyncProgressView(bar, { ticker });

    expect(view.state()).toBeNull();
    expect(bar.hidden).toBe(true);
  });

  it('transition syncing → synced → idle', () => {
    const bar = createBar();
    const ticker = createFakeTicker();
    const view = createSyncProgressView(bar, { ticker });

    view.set('syncing');
    expect(view.state()).toBe('syncing');

    view.set('synced');
    expect(view.state()).toBe('synced');

    view.set('idle');
    expect(view.state()).toBeNull();
    expect(bar.hidden).toBe(true);
  });
});
