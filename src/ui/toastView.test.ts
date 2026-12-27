import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ticker } from '../services/ticker';
import { createToastView, TOAST_DURATION_MS } from './toastView';

/** Тикер с одним отложенным вызовом: как настоящий, но срабатывает только по fire(). */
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

describe('createToastView', () => {
  let region: HTMLElement;
  let ticker: RecordingTicker;
  let view: ReturnType<typeof createToastView>;

  const toast = (): HTMLElement | null => region.querySelector('.toast');
  const text = (): string => region.querySelector('.toast-text')?.textContent ?? '';
  const action = (): HTMLButtonElement | null => region.querySelector('.toast-action');

  beforeEach(() => {
    document.body.innerHTML = '<div id="toasts" role="status" aria-live="polite"></div>';
    region = document.getElementById('toasts') ?? document.createElement('div');
    ticker = new RecordingTicker();
    view = createToastView(region, { ticker });
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('is hidden until the first message', () => {
    expect(view.isVisible()).toBe(false);
    expect(toast()?.hidden).toBe(true);
    expect(region.children.length).toBe(1);
  });

  it('shows the text in the region and hides itself after the default duration', () => {
    view.show({ text: 'Началось: встать' });

    expect(view.isVisible()).toBe(true);
    expect(toast()?.hidden).toBe(false);
    expect(text()).toBe('Началось: встать');
    expect(ticker.delay).toBe(TOAST_DURATION_MS);

    ticker.fire();

    expect(view.isVisible()).toBe(false);
    expect(toast()?.hidden).toBe(true);
  });

  it('uses the duration of the message', () => {
    view.show({ text: 'Удалено', durationMs: 7000 });

    expect(ticker.delay).toBe(7000);
  });

  it('a new message replaces the previous one and restarts the timer', () => {
    view.show({ text: 'Первое', durationMs: 1000 });

    // Первый таймер отменён: сработать должен только второй.
    ticker.callback = null;
    view.show({ text: 'Второе', durationMs: 3000 });

    expect(text()).toBe('Второе');
    expect(ticker.delay).toBe(3000);
    expect(region.querySelectorAll('.toast').length).toBe(1);
    expect(view.isVisible()).toBe(true);
  });

  it('hide() hides the toast and cancels the timer; a later tick changes nothing', () => {
    view.show({ text: 'Сообщение' });
    const scheduled = ticker.callback;

    view.hide();
    const afterHide = ticker.callback;
    scheduled?.();

    expect(view.isVisible()).toBe(false);
    expect(toast()?.hidden).toBe(true);
    expect(afterHide).toBeNull();
    expect(view.isVisible()).toBe(false);
  });

  it('without an action there is no action button', () => {
    view.show({ text: 'Сообщение' });

    expect(action()?.hidden).toBe(true);
    expect(action()?.textContent).toBe('');
  });

  it('an action button runs the action and hides the toast first', () => {
    const calls: string[] = [];
    view.show({
      text: 'Удалено',
      actionLabel: 'Отменить',
      onAction: () => {
        calls.push(`visible=${view.isVisible()}`);
      },
    });

    expect(action()?.hidden).toBe(false);
    expect(action()?.textContent).toBe('Отменить');
    expect(action()?.type).toBe('button');

    action()?.click();

    expect(calls).toEqual(['visible=false']);
    expect(view.isVisible()).toBe(false);
  });

  it('the action is forgotten once the toast is hidden or replaced', () => {
    const onAction = vi.fn();
    view.show({ text: 'Первое', actionLabel: 'Отменить', onAction });
    view.hide();
    view.show({ text: 'Второе' });

    action()?.click();

    expect(onAction).not.toHaveBeenCalled();
  });

  it('an empty action label means no button, even with an action', () => {
    const onAction = vi.fn();
    view.show({ text: 'Сообщение', actionLabel: '', onAction });

    expect(action()?.hidden).toBe(true);
  });
});
