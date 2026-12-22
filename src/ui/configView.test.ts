import { afterEach, describe, expect, it } from 'vitest';
import type { ConfigViewElements } from './configView';
import { createConfigView } from './configView';

function makeElements(): ConfigViewElements {
  const notice = document.createElement('p');
  notice.id = 'config-notice';
  notice.className = 'notice';
  notice.setAttribute('role', 'status');
  notice.hidden = true;
  document.body.append(notice);
  return { notice };
}

describe('createConfigView', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('an info message shows the text with class notice-info', () => {
    const elements = makeElements();
    const view = createConfigView(elements);

    view.setNotice({ kind: 'info', text: 'Конфигурация загружена' });

    expect(elements.notice.hidden).toBe(false);
    expect(elements.notice.textContent).toBe('Конфигурация загружена');
    expect(elements.notice.className).toBe('notice notice-info');
    expect(elements.notice.id).toBe('config-notice');
    expect(elements.notice.getAttribute('role')).toBe('status');
  });

  it('a warning message replaces the previous one and switches the class', () => {
    const elements = makeElements();
    const view = createConfigView(elements);
    view.setNotice({ kind: 'info', text: 'Сохранено' });

    view.setNotice({ kind: 'warning', text: 'Это не файл конфигурации' });

    expect(elements.notice.className).toBe('notice notice-warning');
    expect(elements.notice.textContent).toBe('Это не файл конфигурации');
    expect(elements.notice.hidden).toBe(false);
  });

  it('null hides the block and clears the text', () => {
    const elements = makeElements();
    const view = createConfigView(elements);
    view.setNotice({ kind: 'info', text: 'Сохранено' });

    view.setNotice(null);

    expect(elements.notice.hidden).toBe(true);
    expect(elements.notice.textContent).toBe('');
  });

  it('markup in the message text is shown as text', () => {
    const elements = makeElements();
    const view = createConfigView(elements);

    view.setNotice({ kind: 'warning', text: '<b>файл</b>' });

    expect(elements.notice.querySelector('b')).toBeNull();
    expect(elements.notice.textContent).toBe('<b>файл</b>');
  });
});
