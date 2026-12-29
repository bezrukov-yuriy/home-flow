import { afterEach, describe, expect, it } from 'vitest';
import { createTabBadge } from './tabBadge';

/** Кнопка вкладки как в plan.html: подпись внутри, без счётчика. */
function makeButton(id = 'tab-todo'): HTMLButtonElement {
  const button = document.createElement('button');
  button.id = id;
  button.className = 'tab';
  button.type = 'button';
  button.setAttribute('role', 'tab');
  const label = document.createElement('span');
  label.className = 'tab-label';
  label.textContent = 'Задачи';
  button.append(label);
  document.body.append(button);
  return button;
}

function badgeOf(button: HTMLElement): HTMLSpanElement | null {
  return button.querySelector<HTMLSpanElement>('.tab-badge');
}

describe('createTabBadge', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('до первого ненулевого числа счётчика в кнопке нет; set(0) и set(-1) его не создают', () => {
    const button = makeButton();
    const badge = createTabBadge(button);

    badge.set(0);
    badge.set(-1);

    expect(badgeOf(button)).toBeNull();
    expect(button.children.length).toBe(1);
  });

  it('set(3): в кнопке появляется span.tab-badge с текстом «3», aria-hidden="true", без data-level, не hidden', () => {
    const button = makeButton();
    const badge = createTabBadge(button);

    badge.set(3);

    const element = badgeOf(button);
    expect(element).not.toBeNull();
    expect(element?.className).toBe('tab-badge');
    expect(element?.textContent).toBe('3');
    expect(element?.getAttribute('aria-hidden')).toBe('true');
    expect(element?.getAttribute('data-level')).toBeNull();
    expect(element?.hidden).toBe(false);
    // Счётчик — последний ребёнок кнопки, после подписи; он внутри кнопки, поэтому клик по нему — клик по вкладке.
    expect(button.lastElementChild).toBe(element);
    expect(button.contains(element)).toBe(true);
  });

  it('уровень подсветки: 5 → без data-level; 6 → warn; 10 → warn; 11 → alert; 2 → атрибут снят', () => {
    const button = makeButton();
    const badge = createTabBadge(button);

    badge.set(5);
    expect(badgeOf(button)?.getAttribute('data-level')).toBeNull();

    badge.set(6);
    expect(badgeOf(button)?.getAttribute('data-level')).toBe('warn');

    badge.set(10);
    expect(badgeOf(button)?.getAttribute('data-level')).toBe('warn');

    badge.set(11);
    expect(badgeOf(button)?.getAttribute('data-level')).toBe('alert');

    badge.set(2);
    expect(badgeOf(button)?.getAttribute('data-level')).toBeNull();
  });

  it('число и элемент: то же число не меняет текст, новое число меняет текст в том же элементе', () => {
    const button = makeButton();
    const badge = createTabBadge(button);

    badge.set(7);
    const element = badgeOf(button);
    expect(element?.textContent).toBe('7');

    badge.set(7);
    badge.set(12);
    expect(badgeOf(button)).toBe(element);
    expect(element?.textContent).toBe('12');
  });

  it('set(0) прячет счётчик (hidden), текст и уровень остаются; set(4) показывает тот же элемент', () => {
    const button = makeButton();
    const badge = createTabBadge(button);

    badge.set(12);
    const element = badgeOf(button);
    expect(element?.getAttribute('data-level')).toBe('alert');

    badge.set(0);
    expect(badgeOf(button)).toBe(element);
    expect(element?.hidden).toBe(true);

    badge.set(4);
    expect(badgeOf(button)).toBe(element);
    expect(element?.hidden).toBe(false);
    expect(element?.textContent).toBe('4');
    expect(element?.getAttribute('data-level')).toBeNull();
  });

  it('счётчик живёт в своей кнопке: кнопки вкладок не затрагиваются', () => {
    const todo = makeButton();
    const daily = makeButton('tab-daily');
    createTabBadge(todo).set(9);

    expect(badgeOf(todo)?.textContent).toBe('9');
    expect(badgeOf(daily)).toBeNull();
  });
});
