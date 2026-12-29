import { afterEach, describe, expect, it } from 'vitest';
import { createDisclosure } from './disclosure';

/** Собирает свёртываемый блок: кнопка-заголовок, тело с полем текста и посторонняя кнопка рядом. */
function makeDisclosure(options: { withFocusTarget?: boolean; expanded?: boolean } = {}) {
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.id = 'toggle';
  toggle.setAttribute('aria-controls', 'body');
  toggle.textContent = 'Изменить расписание';

  const body = document.createElement('div');
  body.id = 'body';
  const field = document.createElement('textarea');
  field.value = '🌅 09:00 встать';
  body.append(field);

  const outside = document.createElement('button');
  outside.textContent = 'Другая кнопка';

  if (options.expanded === true) {
    // Разметка, в которой блок оставался развёрнутым: блок всё равно начинается свёрнутым.
    toggle.setAttribute('aria-expanded', 'true');
  }
  else {
    body.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
  }

  document.body.append(toggle, body, outside);
  const disclosure = createDisclosure({
    toggle,
    body,
    focusTarget: options.withFocusTarget === false ? undefined : field,
  });
  return { toggle, body, field, outside, disclosure };
}

describe('createDisclosure', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('starts collapsed: the body is hidden and the toggle is not expanded', () => {
    const { toggle, body, disclosure } = makeDisclosure();

    expect(body.hidden).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(disclosure.isExpanded()).toBe(false);
  });

  it('starts collapsed even when the markup left the block expanded', () => {
    const { toggle, body, disclosure } = makeDisclosure({ expanded: true });

    expect(body.hidden).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(disclosure.isExpanded()).toBe(false);
  });

  it('a click expands the body, moves focus into the field and puts the caret at its end', () => {
    const { toggle, body, field, disclosure } = makeDisclosure();

    toggle.click();

    expect(body.hidden).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(disclosure.isExpanded()).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(field.value.length);
    expect(field.selectionEnd).toBe(field.value.length);
  });

  it('a second click collapses the body and returns focus to the toggle', () => {
    const { toggle, body, field, disclosure } = makeDisclosure();
    toggle.click();
    expect(document.activeElement).toBe(field);

    toggle.click();

    expect(body.hidden).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(disclosure.isExpanded()).toBe(false);
    expect(document.activeElement).toBe(toggle);
  });

  it('the second click of a double click does not collapse the block again', () => {
    const { toggle, body, disclosure } = makeDisclosure();
    toggle.click();

    toggle.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));

    expect(body.hidden).toBe(false);
    expect(disclosure.isExpanded()).toBe(true);
  });

  it('collapsing does not touch focus that is outside the body', () => {
    const { body, outside, disclosure } = makeDisclosure();
    disclosure.expand();
    outside.focus();

    disclosure.setExpanded(false);

    expect(body.hidden).toBe(true);
    expect(document.activeElement).toBe(outside);
  });

  it('expand({ focus }) opens the block and focuses the field — also when the block is already open', () => {
    const { toggle, body, field, outside, disclosure } = makeDisclosure();

    disclosure.expand({ focus: true });

    expect(body.hidden).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(field);

    // Фокус ушёл из поля (например, в список продуктов), а блок остался раскрыт: повторный вызов снова ведёт в поле.
    outside.focus();
    expect(document.activeElement).toBe(outside);

    disclosure.expand({ focus: true });

    expect(document.activeElement).toBe(field);
  });

  it('expand() without options opens the block and leaves focus where it was', () => {
    const { body, outside, disclosure } = makeDisclosure();
    outside.focus();

    disclosure.expand();

    expect(body.hidden).toBe(false);
    expect(document.activeElement).toBe(outside);
  });

  it('setExpanded is idempotent and the state follows it', () => {
    const { body, disclosure } = makeDisclosure();

    disclosure.setExpanded(true);
    disclosure.setExpanded(true);
    expect(body.hidden).toBe(false);
    expect(disclosure.isExpanded()).toBe(true);

    disclosure.setExpanded(false);
    disclosure.setExpanded(false);
    expect(body.hidden).toBe(true);
    expect(disclosure.isExpanded()).toBe(false);
  });

  it('without a focus target a click expands the body and leaves focus alone', () => {
    const { toggle, body, field, disclosure } = makeDisclosure({ withFocusTarget: false });
    toggle.focus();

    toggle.click();

    expect(body.hidden).toBe(false);
    expect(disclosure.isExpanded()).toBe(true);
    expect(document.activeElement).toBe(toggle);
    expect(document.activeElement).not.toBe(field);
  });
});
