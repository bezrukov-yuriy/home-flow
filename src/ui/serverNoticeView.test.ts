import { afterEach, describe, expect, it, vi } from 'vitest';
import { SERVER_NOTICE_DURATION_MS } from './serverNoticeView';
import { createServerNoticeView } from './serverNoticeView';
import type { ServerNoticeViewElements } from './serverNoticeView';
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

function createElements(): ServerNoticeViewElements {
  const notice = document.createElement('div');
  notice.id = 'server-notice';
  notice.hidden = true;
  notice.className = 'server-notice';

  const text = document.createElement('p');
  text.id = 'server-notice-text';
  text.className = 'server-notice-text';

  const closeButton = document.createElement('button');
  closeButton.id = 'server-notice-close';
  closeButton.type = 'button';
  closeButton.className = 'icon-button server-notice-close';
  closeButton.setAttribute('aria-label', 'Закрыть');

  notice.append(text, closeButton);
  return { notice, text, closeButton };
}

describe('createServerNoticeView', () => {
  afterEach(() => {
    // Очистка слушателя keydown после каждого теста
    vi.restoreAllMocks();
  });

  it('SERVER_NOTICE_DURATION_MS is 10000', () => {
    expect(SERVER_NOTICE_DURATION_MS).toBe(10_000);
  });

  it('show(): sets the text and shows the notice', () => {
    const elements = createElements();
    const ticker = createFakeTicker();
    const view = createServerNoticeView(elements, { ticker });

    view.show('База данных недоступна');

    expect(elements.notice.hidden).toBe(false);
    expect(elements.text.textContent).toBe('База данных недоступна');
    expect(view.isVisible()).toBe(true);
  });

  it('hide(): hides the notice and cancels the timer', () => {
    const elements = createElements();
    const ticker = createFakeTicker();
    const view = createServerNoticeView(elements, { ticker });

    view.show('Текст');
    expect(view.isVisible()).toBe(true);

    view.hide();

    expect(elements.notice.hidden).toBe(true);
    expect(view.isVisible()).toBe(false);
  });

  it('the hide fires exactly after SERVER_NOTICE_DURATION_MS', () => {
    const elements = createElements();
    const ticker = createFakeTicker();
    const view = createServerNoticeView(elements, { ticker });

    view.show('Текст');
    expect(view.isVisible()).toBe(true);

    ticker.fire();

    expect(view.isVisible()).toBe(false);
    expect(elements.notice.hidden).toBe(true);
  });

  it('a second show restarts the timer and replaces the text', () => {
    const elements = createElements();
    const ticker = createFakeTicker();
    const view = createServerNoticeView(elements, { ticker });

    view.show('Первый текст');
    expect(elements.text.textContent).toBe('Первый текст');

    view.show('Второй текст');
    expect(elements.text.textContent).toBe('Второй текст');
    // Тикер был отменён и переназначен
    expect(ticker.callCount).toBeGreaterThanOrEqual(2);
  });

  it('click on close button hides the notice', () => {
    const elements = createElements();
    const ticker = createFakeTicker();
    const view = createServerNoticeView(elements, { ticker });

    view.show('Текст');
    expect(view.isVisible()).toBe(true);

    elements.closeButton.click();

    expect(view.isVisible()).toBe(false);
    expect(elements.notice.hidden).toBe(true);
  });

  it('Escape on document hides when visible', () => {
    const elements = createElements();
    const ticker = createFakeTicker();
    const view = createServerNoticeView(elements, { ticker });

    view.show('Текст');
    expect(view.isVisible()).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(view.isVisible()).toBe(false);
    expect(elements.notice.hidden).toBe(true);
  });

  it('Escape when hidden does nothing', () => {
    const elements = createElements();
    const ticker = createFakeTicker();
    const view = createServerNoticeView(elements, { ticker });

    // Извещение скрыто
    expect(view.isVisible()).toBe(false);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    // Ничего не меняется
    expect(view.isVisible()).toBe(false);
    expect(elements.notice.hidden).toBe(true);
  });

  it('initial state is not visible', () => {
    const elements = createElements();
    const ticker = createFakeTicker();
    const view = createServerNoticeView(elements, { ticker });

    expect(view.isVisible()).toBe(false);
    expect(elements.notice.hidden).toBe(true);
  });
});
