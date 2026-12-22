import { afterEach, describe, expect, it } from 'vitest';
import type { ShoppingViewElements } from './shoppingView';
import { createShoppingView } from './shoppingView';
import { parseShopping, sortShopping, updateShoppingItem } from '../domain/shopping';
import type { ShoppingEntry } from '../domain/shopping';

/** Продукты из текста — с номерами строк, как их возвращает parseShopping. */
function entriesOf(text: string): readonly ShoppingEntry[] {
  return parseShopping(text).entries;
}

function makeElements(): ShoppingViewElements {
  const list = document.createElement('ul');
  list.id = 'shopping-list';
  const issues = document.createElement('div');
  issues.id = 'shopping-issues';
  issues.hidden = true;
  const storageWarning = document.createElement('p');
  storageWarning.hidden = true;
  document.body.append(list, issues, storageWarning);
  return { list, issues, storageWarning };
}

function row(list: HTMLElement, index: number): {
  li: Element;
  toggle: Element | null;
  checkbox: HTMLElement | null;
  name: Element | null;
  count: HTMLElement | null;
  unit: HTMLElement | null;
} | null {
  const li = list.children[index];
  return li === undefined
    ? null
    : {
        li,
        toggle: li.querySelector('.purchase-toggle'),
        checkbox: li.querySelector('.purchase-check'),
        name: li.querySelector('.purchase-name'),
        count: li.querySelector('.purchase-count'),
        unit: li.querySelector('.purchase-unit'),
      };
}

describe('createShoppingView', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('renders one li.purchase per product in array order: label with checkbox and name, count input, unit', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);

    view.render(entriesOf('огурцы - 1 кг'), []);

    expect(elements.list.children.length).toBe(1);
    const first = row(elements.list, 0);
    expect(first?.li.tagName).toBe('LI');
    expect(first?.li.className).toBe('purchase');
    expect(first?.toggle?.tagName).toBe('LABEL');
    expect(first?.toggle?.className).toBe('purchase-toggle');
    expect(first?.checkbox?.tagName).toBe('INPUT');
    expect(first?.checkbox?.getAttribute('type')).toBe('checkbox');
    expect(first?.checkbox?.getAttribute('class')).toBe('purchase-check');
    expect(first?.checkbox?.getAttribute('aria-label')).toBe('Куплено: огурцы');
    expect((first?.checkbox as HTMLInputElement | null)?.checked).toBe(false);
    expect(first?.name?.className).toBe('purchase-name');
    expect(first?.name?.textContent).toBe('огурцы');
    expect(first?.count?.tagName).toBe('INPUT');
    expect(first?.count?.getAttribute('type')).toBe('number');
    expect(first?.count?.getAttribute('class')).toBe('purchase-count');
    expect(first?.count?.getAttribute('step')).toBe('any');
    expect(first?.count?.getAttribute('min')).toBe('0');
    expect(first?.count?.getAttribute('aria-label')).toBe('Количество: огурцы');
    expect((first?.count as HTMLInputElement | null)?.value).toBe('1');
    expect(first?.unit?.className).toBe('purchase-unit');
    expect(first?.unit?.textContent).toBe('кг');
    expect(first?.unit?.hidden).toBe(false);
    // Строка: метка (флажок, название), поле количества, единицы.
    expect(first?.li.childNodes.length).toBe(3);
    expect(first?.li.childNodes[0]).toBe(first?.toggle);
    expect(first?.toggle?.childNodes.length).toBe(2);
    expect(first?.toggle?.childNodes[0]).toBe(first?.checkbox);
    expect(first?.toggle?.childNodes[1]).toBe(first?.name);
    expect((first?.toggle as HTMLLabelElement | null)?.control).toBe(first?.checkbox);
    expect(first?.li.childNodes[1]).toBe(first?.count);
    expect(first?.li.childNodes[2]).toBe(first?.unit);
  });

  it('a product without units has no visible unit element; a fractional count is written as typed', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);

    view.render(entriesOf('яйца - 10\nсахар - 0,5 кг'), []);

    const eggs = row(elements.list, 0);
    const sugar = row(elements.list, 1);
    expect(eggs?.unit?.textContent).toBe('');
    expect(eggs?.unit?.hidden).toBe(true);
    expect((sugar?.count as HTMLInputElement | null)?.value).toBe('0.5');
    expect(row(elements.list, 1)?.name?.textContent).toBe('сахар');
  });

  it('a checked product gets class "done" and a checked checkbox; it is shown where the array has it', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    const entries = entriesOf('огурцы - 1 кг\nхлеб - 1 шт');
    const first = entries[0];
    if (first === undefined) {
      throw new Error('продукты не разобрались');
    }
    const update = updateShoppingItem(entries, first, { check: true });
    const done = update?.item ?? first;

    view.render([entries[1] ?? first, done], []);

    const last = row(elements.list, 1);
    expect(last?.li.className).toBe('purchase done');
    expect((last?.checkbox as HTMLInputElement | null)?.checked).toBe(true);
    expect(last?.name?.textContent).toBe('огурцы');
    expect(row(elements.list, 0)?.li.className).toBe('purchase');
  });

  it('reuses the same li for a product with the same line id and updates its contents', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    view.render(entriesOf('огурцы - 1 кг\nхлеб - 1 шт'), []);
    const firstBefore = row(elements.list, 0)?.li;

    view.render(entriesOf('огурцы - 2 кг\nхлеб - 1 шт'), []);

    expect(row(elements.list, 0)?.li).toBe(firstBefore);
    expect((row(elements.list, 0)?.count as HTMLInputElement | null)?.value).toBe('2');
  });

  it('removes li of products that disappeared; empty list → list is empty', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    view.render(entriesOf('огурцы - 1 кг\nхлеб - 1 шт'), []);
    expect(elements.list.children.length).toBe(2);

    view.render(entriesOf('огурцы - 1 кг'), []);
    expect(elements.list.children.length).toBe(1);
    expect(row(elements.list, 0)?.name?.textContent).toBe('огурцы');

    view.render([], []);
    expect(elements.list.children.length).toBe(0);
  });

  it('shows the block of problem lines with their numbers and messages, and hides it without problems', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    const result = parseShopping('огурцы - 1 кг\nогурцы 1 кг\n   - 2 кг');

    view.render(result.entries, result.issues);

    expect(elements.issues.hidden).toBe(false);
    expect(elements.issues.querySelector('.issues-title')?.textContent).toBe('Не распознано строк: 2');
    const items = elements.issues.querySelectorAll('.issues-list li');
    expect(items.length).toBe(2);
    expect(items[0]?.textContent).toContain('Строка 2:');
    expect(items[0]?.querySelector('.issue-code')?.textContent).toBe('«огурцы 1 кг»');
    expect(items[0]?.textContent).toContain('ожидается «название - количество»');
    expect(items[1]?.textContent).toContain('Строка 3:');
    expect(items[1]?.textContent).toContain('не хватает названия');

    view.render(result.entries, []);

    expect(elements.issues.hidden).toBe(true);
    expect(elements.issues.children.length).toBe(0);
  });

  it('a name containing <b>жирный</b> is shown as literal text', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);

    view.render(entriesOf('<b>жирный</b> - 1 кг'), []);

    expect(elements.list.querySelector('b')).toBeNull();
    expect(row(elements.list, 0)?.name?.textContent).toBe('<b>жирный</b>');
  });

  it('itemFor returns the product for the label, the checkbox, the name, the count input and the row itself', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    const entries = entriesOf('огурцы - 1 кг\nхлеб - 1 шт');
    view.render(entries, []);

    expect(view.itemFor(row(elements.list, 0)?.toggle ?? null)).toBe(entries[0]);
    expect(view.itemFor(row(elements.list, 0)?.checkbox ?? null)).toBe(entries[0]);
    expect(view.itemFor(row(elements.list, 0)?.name ?? null)).toBe(entries[0]);
    expect(view.itemFor(row(elements.list, 0)?.count ?? null)).toBe(entries[0]);
    expect(view.itemFor(row(elements.list, 0)?.li ?? null)).toBe(entries[0]);
    expect(view.itemFor(row(elements.list, 1)?.checkbox ?? null)).toBe(entries[1]);
  });

  it('itemFor returns null for a click outside the product rows', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    view.render(entriesOf('огурцы - 1 кг'), []);

    expect(view.itemFor(elements.list)).toBeNull();
    expect(view.itemFor(document.body)).toBeNull();
    expect(view.itemFor(null)).toBeNull();
  });

  it('itemFor follows the product to its new row after re-render', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    const entries = entriesOf('огурцы - 1 кг\nхлеб - 1 шт');
    view.render(entries, []);
    const first = entries[0];
    if (first === undefined) {
      throw new Error('продукты не разобрались');
    }

    const update = updateShoppingItem(entries, first, { check: true });
    view.render(sortShopping(update?.items ?? []), []);

    expect(view.itemFor(row(elements.list, 1)?.checkbox ?? null)).toBe(update?.item);
    expect(view.itemFor(row(elements.list, 1)?.count ?? null)).toBe(update?.item);
    expect(view.itemFor(row(elements.list, 0)?.checkbox ?? null)).toBe(entries[1]);
  });

  it('focusCheck moves focus to the checkbox of the product', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    const entries = entriesOf('огурцы - 1 кг\nхлеб - 1 шт');
    view.render(entries, []);

    const second = entries[1];
    if (second === undefined) {
      throw new Error('продукты не разобрались');
    }

    view.focusCheck(second);

    expect(document.activeElement).toBe(row(elements.list, 1)?.checkbox);
  });

  it('setStorageWarning(true) → hidden === false; setStorageWarning(false) → hidden === true', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    view.setStorageWarning(true);
    expect(elements.storageWarning.hidden).toBe(false);
    view.setStorageWarning(false);
    expect(elements.storageWarning.hidden).toBe(true);
  });
});

describe('createShoppingView: subgroups', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  /** Строки продуктов в порядке документа — подгруппы не меняют этот порядок. */
  function rowsOf(list: HTMLElement): Element[] {
    return [...list.querySelectorAll('li.purchase')];
  }

  it('products with the same beginning of the name are shown in a subgroup at the place of the first one', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);

    view.render(entriesOf('огурцы - 1 кг\nхлеб - 1 шт\nогурцы маринованные - 1 банка'), []);

    expect(elements.list.children.length).toBe(2);
    const group = elements.list.children[0];
    expect(group?.tagName).toBe('LI');
    expect(group?.className).toBe('purchase-group');
    // Подгруппа: заголовок с общим началом названий и вложенный список строк.
    expect(group?.children.length).toBe(2);
    expect(group?.children[0]?.className).toBe('purchase-group-title');
    expect(group?.children[0]?.textContent).toBe('огурцы');
    expect(group?.children[1]?.tagName).toBe('UL');
    expect(group?.children[1]?.className).toBe('purchase-group-list');
    expect([...(group?.children[1]?.children ?? [])].map((li) => li.className)).toEqual(['purchase', 'purchase']);
    expect([...elements.list.querySelectorAll('.purchase-name')].map((node) => node.textContent)).toEqual([
      'огурцы',
      'огурцы маринованные',
      'хлеб',
    ]);
    expect(row(elements.list, 1)?.name?.textContent).toBe('хлеб');
  });

  it('a subgroup appears with a second product of the same beginning and disappears with it; rows are reused', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    view.render(entriesOf('огурцы - 1 кг'), []);
    const cucumber = row(elements.list, 0)?.li;
    expect(elements.list.querySelector('.purchase-group')).toBeNull();

    view.render(entriesOf('огурцы - 1 кг\nогурцы маринованные - 1 банка'), []);

    expect(elements.list.children[0]?.className).toBe('purchase-group');
    expect(elements.list.querySelector('li.purchase')).toBe(cucumber);

    view.render(entriesOf('огурцы - 1 кг'), []);

    expect(elements.list.querySelector('.purchase-group')).toBeNull();
    expect(row(elements.list, 0)?.li).toBe(cucumber);
  });

  it('different beginnings give no subgroups: the list stays flat', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);

    view.render(entriesOf('огурцы - 1 кг\nхлеб - 1 шт\nмолоко - 5л'), []);

    expect(elements.list.querySelector('.purchase-group')).toBeNull();
    expect(elements.list.children.length).toBe(3);
  });

  it('a checked product is not grouped with an unchecked one; the heading itself gives no product', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    const entries = entriesOf('молоко - 5л\nхлеб - 1 шт\nмолоко топлёное - 1л');
    view.render(entries, []);
    const milk = entries[0];
    if (milk === undefined) {
      throw new Error('продукты не разобрались');
    }

    expect(view.itemFor(elements.list.querySelector('.purchase-group-title'))).toBeNull();
    expect(view.itemFor(rowsOf(elements.list)[1] ?? null)).toBe(entries[2]);
    expect(view.itemFor(rowsOf(elements.list)[1]?.querySelector('.purchase-check') ?? null)).toBe(entries[2]);

    const update = updateShoppingItem(entries, milk, { check: true });
    view.render(sortShopping(update?.items ?? []), []);

    expect(elements.list.querySelector('.purchase-group')).toBeNull();
    expect(rowsOf(elements.list).map((li) => li.className)).toEqual(['purchase', 'purchase', 'purchase done']);
    expect(view.itemFor(rowsOf(elements.list)[2] ?? null)).toBe(update?.item ?? null);
  });

  it('focusCheck moves focus to the checkbox inside a subgroup', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    const entries = entriesOf('молоко - 5л\nмолоко топлёное - 1л');
    view.render(entries, []);
    const second = entries[1];
    if (second === undefined) {
      throw new Error('продукты не разобрались');
    }

    view.focusCheck(second);

    expect(document.activeElement).toBe(rowsOf(elements.list)[1]?.querySelector('.purchase-check'));
  });
});
