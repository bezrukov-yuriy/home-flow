import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { Ticker } from '../services/ticker';
import { createToastView } from '../ui/toastView';
import type { ToastMessage } from '../ui/toastView';
import { createUndo, UNDO_ACTION_LABEL, UNDO_DURATION_MS } from './createUndo';
import type { Undo } from './createUndo';

/** Тикер с одним отложенным вызовом. */
class RecordingTicker implements Ticker {
  callback: (() => void) | null = null;
  delay: number | null = null;

  schedule(callback: () => void, delayMs: number): void {
    this.callback = callback;
    this.delay = delayMs;
  }

  cancel(): void {
    this.callback = null;
  }

  fire(): void {
    const callback = this.callback;
    this.callback = null;
    callback?.();
  }
}

/** Тост с записью показов. */
function recordingToast(): { show: Mock<(message: ToastMessage) => void>; hide: Mock<() => void> } & Parameters<typeof createUndo>[0] {
  return { show: vi.fn<(message: ToastMessage) => void>(), hide: vi.fn<() => void>() };
}

describe('createUndo', () => {
  let toast: ReturnType<typeof recordingToast>;
  let ticker: RecordingTicker;
  let undo: Undo;

  beforeEach(() => {
    toast = recordingToast();
    ticker = new RecordingTicker();
    undo = createUndo(toast, { ticker });
  });

  it('has nothing to undo until an action is pushed', () => {
    expect(undo.canUndo()).toBe(false);
    expect(undo.undo()).toBe(false);
    expect(toast.show).not.toHaveBeenCalled();
  });

  it('push shows the toast with the label, the action and the undo duration', () => {
    const restore = vi.fn();

    undo.push({ label: 'Все задачи удалены', restore });

    expect(undo.canUndo()).toBe(true);
    expect(toast.show).toHaveBeenCalledTimes(1);
    expect(toast.show).toHaveBeenCalledWith({
      text: 'Все задачи удалены',
      actionLabel: UNDO_ACTION_LABEL,
      onAction: expect.any(Function),
      durationMs: UNDO_DURATION_MS,
    });
    expect(UNDO_DURATION_MS).toBe(7000);
    expect(restore).not.toHaveBeenCalled();
  });

  it('undo restores once and empties the cell', () => {
    const restore = vi.fn();
    undo.push({ label: 'Удалено', restore });

    expect(undo.undo()).toBe(true);
    expect(restore).toHaveBeenCalledTimes(1);
    expect(undo.canUndo()).toBe(false);
    expect(undo.undo()).toBe(false);
    expect(restore).toHaveBeenCalledTimes(1);
  });

  it('a new action replaces the previous one: only the last can be undone', () => {
    const first = vi.fn();
    const second = vi.fn();
    undo.push({ label: 'Первое', restore: first });
    const firstAction = toast.show.mock.calls[0]?.[0].onAction;

    undo.push({ label: 'Второе', restore: second });
    // Колбэк кнопки прежнего тоста мог остаться у представления: он больше ничего не делает.
    firstAction?.();

    expect(first).not.toHaveBeenCalled();
    expect(toast.show).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'Второе' }));

    undo.undo();

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('the action button of the toast undoes the action', () => {
    const restore = vi.fn();
    undo.push({ label: 'Удалено', restore });

    toast.show.mock.calls[0]?.[0].onAction?.();

    expect(restore).toHaveBeenCalledTimes(1);
    expect(undo.canUndo()).toBe(false);
  });

  it('after the toast expires the cell is empty: a late undo does nothing', () => {
    const restore = vi.fn();
    undo.push({ label: 'Удалено', restore });
    expect(ticker.delay).toBe(UNDO_DURATION_MS);

    ticker.fire();

    expect(undo.canUndo()).toBe(false);
    expect(undo.undo()).toBe(false);
    expect(restore).not.toHaveBeenCalled();
  });

  it('clear forgets the action, cancels the timer and hides the toast', () => {
    const restore = vi.fn();
    undo.push({ label: 'Удалено', restore });

    undo.clear();
    ticker.fire();
    undo.undo();

    expect(undo.canUndo()).toBe(false);
    expect(restore).not.toHaveBeenCalled();
    expect(toast.hide).toHaveBeenCalledTimes(1);
  });

  it('undo cancels the expiry timer', () => {
    undo.push({ label: 'Удалено', restore: () => undefined });

    undo.undo();
    ticker.fire();

    expect(ticker.callback).toBeNull();
  });
});

describe('createUndo with the real toast view', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('the toast shows the label with the «Отменить» button; the click restores and hides the toast', () => {
    document.body.innerHTML = '<div id="toasts" role="status" aria-live="polite"></div>';
    const region = document.getElementById('toasts') ?? document.createElement('div');
    const ticker = new RecordingTicker();
    const toastView = createToastView(region, { ticker });
    const undo = createUndo(toastView, { ticker });
    const restore = vi.fn();

    undo.push({ label: 'Удалена задача: Купить хлеб', restore });

    expect(region.querySelector('.toast-text')?.textContent).toBe('Удалена задача: Купить хлеб');
    const button = region.querySelector<HTMLButtonElement>('.toast-action');
    expect(button?.textContent).toBe('Отменить');
    expect(button?.hidden).toBe(false);

    button?.click();

    expect(restore).toHaveBeenCalledTimes(1);
    expect(toastView.isVisible()).toBe(false);
    expect(undo.canUndo()).toBe(false);
  });
});
