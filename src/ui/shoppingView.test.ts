import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShoppingView, ShoppingViewElements } from './shoppingView';
import { createShoppingView } from './shoppingView';
import { parseShopping, setAllShoppingChecks, sortShopping, updateShoppingItem } from '../domain/shopping';
import type { ShoppingEntry } from '../domain/shopping';

/** Продукты из текста — с номерами строк, как их возвращает parseShopping. */
function entriesOf(text: string): readonly ShoppingEntry[] {
  return parseShopping(text).entries;
}

/**
 * Кнопка «Выделить все» — иконка без текста: доступное имя и подсказка называют действие,
 * иконка-флажок показывает состояние (пустой квадрат / квадрат с галочкой).
 */
function expectSelectAll(button: HTMLButtonElement, label: 'Выделить все' | 'Снять выделение'): void {
  expect({
    label: button.getAttribute('aria-label'),
    title: button.getAttribute('title'),
    icon: button.querySelector('svg')?.getAttribute('data-icon'),
    text: button.textContent,
  }).toEqual({ label, title: label, icon: label === 'Выделить все' ? 'square' : 'square-check', text: '' });
}

function makeElements(): ShoppingViewElements {
  const list = document.createElement('ul');
  list.id = 'shopping-list';
  const selectAllButton = document.createElement('button');
  selectAllButton.type = 'button';
  selectAllButton.disabled = true;
  const copyButton = document.createElement('button');
  copyButton.type = 'button';
  copyButton.disabled = true;
  copyButton.textContent = 'Скопировать некупленное';
  const copyNotice = document.createElement('p');
  copyNotice.className = 'notice shopping-copy-notice';
  copyNotice.setAttribute('role', 'status');
  copyNotice.hidden = true;
  const issues = document.createElement('div');
  issues.id = 'shopping-issues';
  issues.hidden = true;
  const storageWarning = document.createElement('p');
  storageWarning.hidden = true;
  document.body.append(list, selectAllButton, copyButton, copyNotice, issues, storageWarning);
  return { list, selectAllButton, copyButton, copyNotice, issues, storageWarning };
}

/** Строки продуктов в порядке документа — по группам и подгруппам. */
function rowsOf(list: HTMLElement): Element[] {
  return [...list.querySelectorAll('li.purchase')];
}

/** Группы верхнего уровня в порядке показа. */
function sectionsOf(list: HTMLElement): Element[] {
  return [...list.children].filter((child) => child.classList.contains('purchase-section'));
}

function row(list: HTMLElement, index: number): {
  li: Element;
  toggle: Element | null;
  checkbox: HTMLElement | null;
  name: Element | null;
  count: HTMLElement | null;
  unit: HTMLElement | null;
} | null {
  const li = rowsOf(list)[index];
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

  it('renders one li.purchase per product: label with checkbox and name, count input, unit', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);

    view.render(entriesOf('огурцы - 1 кг'), []);

    expect(rowsOf(elements.list).length).toBe(1);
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
    expect(first?.unit?.tagName).toBe('INPUT');
    expect(first?.unit?.getAttribute('type')).toBe('text');
    expect(first?.unit?.className).toBe('purchase-unit');
    expect((first?.unit as HTMLInputElement | null)?.value).toBe('кг');
    expect(first?.unit?.getAttribute('aria-label')).toBe('Единицы: огурцы');
    expect(first?.unit?.hidden).toBe(false);
    // Строка: метка (флажок, название), поле количества, поле единиц, кнопка «Удалить».
    expect(first?.li.childNodes.length).toBe(4);
    expect(first?.li.childNodes[0]).toBe(first?.toggle);
    expect(first?.toggle?.childNodes.length).toBe(2);
    expect(first?.toggle?.childNodes[0]).toBe(first?.checkbox);
    expect(first?.toggle?.childNodes[1]).toBe(first?.name);
    expect((first?.toggle as HTMLLabelElement | null)?.control).toBe(first?.checkbox);
    expect(first?.li.childNodes[1]).toBe(first?.count);
    expect(first?.li.childNodes[2]).toBe(first?.unit);
    const remove = first?.li.children[3];
    expect(remove?.tagName).toBe('BUTTON');
    expect(remove?.className).toBe('purchase-delete');
    expect(remove?.getAttribute('type')).toBe('button');
    expect(remove?.getAttribute('aria-label')).toBe('Удалить: огурцы');
    expect(remove?.querySelector('svg')?.getAttribute('data-icon')).toBe('trash');
  });

  it('a product without units shows an empty unit field with the placeholder; a fractional count is written as typed', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);

    view.render(sortShopping(entriesOf('яйца - 10\nсахар - 0,5 кг')), []);

    // «Яйца» — животного происхождения и идут раньше «Прочего»: сахар — вторая строка.
    const eggs = row(elements.list, 0);
    const sugar = row(elements.list, 1);
    expect((eggs?.unit as HTMLInputElement | null)?.value).toBe('');
    expect(eggs?.unit?.getAttribute('placeholder')).toBe('ед.');
    expect(eggs?.unit?.hidden).toBe(false);
    expect((sugar?.count as HTMLInputElement | null)?.value).toBe('0.5');
    expect((sugar?.unit as HTMLInputElement | null)?.value).toBe('кг');
    expect(sugar?.name?.textContent).toBe('сахар');
  });

  it('a checked product gets class "done" and a checked checkbox; it stays in its group, after the unchecked ones', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    const entries = entriesOf('огурцы - 1 кг\nпомидоры - 1 шт');
    const first = entries[0];
    if (first === undefined) {
      throw new Error('продукты не разобрались');
    }
    const update = updateShoppingItem(entries, first, { check: true });

    view.render(sortShopping(update?.items ?? []), []);

    const done = row(elements.list, 1);
    expect(done?.li.className).toBe('purchase done');
    expect((done?.checkbox as HTMLInputElement | null)?.checked).toBe(true);
    expect(done?.name?.textContent).toBe('огурцы');
    expect(row(elements.list, 0)?.li.className).toBe('purchase');
    expect(row(elements.list, 0)?.name?.textContent).toBe('помидоры');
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

  it('removes rows of products that disappeared together with their group; empty list → list is empty', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    view.render(entriesOf('огурцы - 1 кг\nхлеб - 1 шт'), []);
    expect(rowsOf(elements.list).length).toBe(2);
    expect(sectionsOf(elements.list).length).toBe(2);

    view.render(entriesOf('огурцы - 1 кг'), []);
    expect(rowsOf(elements.list).length).toBe(1);
    expect(sectionsOf(elements.list).length).toBe(1);
    expect(row(elements.list, 0)?.name?.textContent).toBe('огурцы');

    view.render([], []);
    expect(elements.list.children.length).toBe(0);
    expect(rowsOf(elements.list).length).toBe(0);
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
    const entries = entriesOf('огурцы - 1 кг\nпомидоры - 1 шт');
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

  it('itemFor follows a product that moved to another group after a rename', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    const entries = entriesOf('огурцы - 1 кг\nсахар - 1 кг');
    view.render(entries, []);
    expect(sectionsOf(elements.list).length).toBe(2);
    expect(view.itemFor(row(elements.list, 1)?.checkbox ?? null)).toBe(entries[1]);

    const second = entries[1];
    if (second === undefined) {
      throw new Error('продукты не разобрались');
    }
    // «Сахар» из «Прочего» стал «помидорами» — уехал в «Овощи», но остался второй строкой.
    const renamed = entries.map((entry) => (entry === second ? { ...entry, name: 'помидоры' } : entry));
    view.render(sortShopping(renamed), []);

    expect(sectionsOf(elements.list).length).toBe(1);
    expect(view.itemFor(row(elements.list, 1)?.checkbox ?? null)).toBe(renamed[1]);
    expect(view.itemFor(row(elements.list, 0)?.checkbox ?? null)).toBe(entries[0]);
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

describe('createShoppingView: группы по категориям', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  /** Элементы группы: кнопка-заголовок, значок, название, счётчик и вложенный список. */
  function sectionNodes(section: Element): {
    toggle: HTMLElement | null;
    marker: Element | null;
    title: Element | null;
    count: Element | null;
    list: HTMLElement | null;
  } {
    return {
      toggle: section.querySelector('.purchase-section-toggle'),
      marker: section.querySelector('.purchase-section-marker'),
      title: section.querySelector('.purchase-section-title'),
      count: section.querySelector('.purchase-section-count'),
      list: section.querySelector('.purchase-section-list'),
    };
  }

  it('the top level holds one section per category in display order: heading button with count and nested list', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);

    view.render(sortShopping(entriesOf('молоко - 5л\nогурцы - 1 кг\nсахар - 1 кг\nбананы - 1 кг\nрис - 1 кг\nхлеб - 1 шт')), []);

    const sections = sectionsOf(elements.list);
    expect(elements.list.children.length).toBe(6);
    expect(sections.map((section) => section.getAttribute('data-category'))).toEqual([
      'vegetables',
      'fruits',
      'bakery',
      'animal',
      'cereals',
      'other',
    ]);
    const first = sections[0];
    expect(first?.tagName).toBe('LI');
    expect(first?.className).toBe('purchase-section');
    // Группа: кнопка-заголовок (значок, название, счётчик) и вложенный список частей.
    expect(first?.children.length).toBe(2);
    const nodes = sectionNodes(first ?? document.createElement('li'));
    expect(nodes.toggle?.tagName).toBe('BUTTON');
    expect(nodes.toggle?.getAttribute('type')).toBe('button');
    expect(nodes.toggle?.className).toBe('purchase-section-toggle');
    expect(nodes.toggle?.getAttribute('aria-expanded')).toBe('true');
    // Значок — SVG-стрелка (вниз у развёрнутой группы: поворот задаёт CSS по aria-expanded).
    expect(nodes.marker?.textContent).toBe('');
    expect(nodes.marker?.firstElementChild?.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(nodes.marker?.getAttribute('aria-hidden')).toBe('true');
    expect(nodes.title?.textContent).toBe('Овощи');
    expect(nodes.count?.textContent).toBe('1');
    expect(nodes.list?.tagName).toBe('UL');
    expect(nodes.list?.className).toBe('purchase-section-list');
    expect(nodes.list?.hidden).toBe(false);
    expect(nodes.list?.getAttribute('id')).toBe(nodes.toggle?.getAttribute('aria-controls'));
    expect([...(nodes.list?.children ?? [])]).toEqual([row(elements.list, 0)?.li]);

    expect(sections.map((section) => sectionNodes(section).title?.textContent)).toEqual([
      'Овощи',
      'Фрукты',
      'Хлебобулочные',
      'Мясное (животного происхождения)',
      'Каши и крупы',
      'Прочее',
    ]);
    expect(rowsOf(elements.list).map((li) => li.querySelector('.purchase-name')?.textContent)).toEqual([
      'огурцы',
      'бананы',
      'хлеб',
      'молоко',
      'рис',
      'сахар',
    ]);
  });

  it('inside a section products keep the array order and the subgroups of a common beginning', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);

    view.render(sortShopping(entriesOf('помидоры - 1 шт\nогурцы маринованные - 1 банка\nогурцы - 1 кг')), []);

    expect(sectionsOf(elements.list).length).toBe(1);
    const list = sectionNodes(sectionsOf(elements.list)[0] ?? document.createElement('li')).list;
    expect([...(list?.children ?? [])].map((child) => child.className)).toEqual(['purchase-group', 'purchase']);
    expect(list?.querySelector('.purchase-group-title')?.textContent).toBe('огурцы');
    expect(rowsOf(elements.list).map((li) => li.querySelector('.purchase-name')?.textContent)).toEqual([
      'огурцы',
      'огурцы маринованные',
      'помидоры',
    ]);
  });

  it('a subgroup appears with a second product of the same beginning and disappears with it; rows are reused', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    view.render(entriesOf('огурцы - 1 кг'), []);
    const cucumber = row(elements.list, 0)?.li;
    expect(elements.list.querySelector('.purchase-group')).toBeNull();

    view.render(entriesOf('огурцы - 1 кг\nогурцы маринованные - 1 банка'), []);

    expect(elements.list.querySelector('.purchase-group')).not.toBeNull();
    expect(row(elements.list, 0)?.li).toBe(cucumber);

    view.render(entriesOf('огурцы - 1 кг'), []);

    expect(elements.list.querySelector('.purchase-group')).toBeNull();
    expect(row(elements.list, 0)?.li).toBe(cucumber);
  });

  it('different beginnings give no subgroups', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);

    view.render(entriesOf('огурцы - 1 кг\nхлеб - 1 шт\nмолоко - 5л'), []);

    expect(elements.list.querySelector('.purchase-group')).toBeNull();
    expect(sectionsOf(elements.list).length).toBe(3);
    expect(rowsOf(elements.list).length).toBe(3);
  });

  it('a checked product is not grouped with an unchecked one; the headings themselves give no product', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    const entries = entriesOf('молоко - 5л\nхлеб - 1 шт\nмолоко топлёное - 1л');
    view.render(entries, []);
    const milk = entries[0];
    if (milk === undefined) {
      throw new Error('продукты не разобрались');
    }

    expect(view.itemFor(elements.list.querySelector('.purchase-group-title'))).toBeNull();
    expect(view.itemFor(elements.list.querySelector('.purchase-section-toggle'))).toBeNull();
    expect(view.itemFor(sectionsOf(elements.list)[0] ?? null)).toBeNull();
    expect(view.itemFor(elements.list.querySelector('.purchase-section-list'))).toBeNull();
    // Порядок показа: группа «Хлебобулочные» раньше «Мясного» — хлеб первая строка.
    expect(view.itemFor(rowsOf(elements.list)[0] ?? null)).toBe(entries[1]);
    expect(view.itemFor(rowsOf(elements.list)[1] ?? null)).toBe(entries[0]);
    expect(view.itemFor(rowsOf(elements.list)[2] ?? null)).toBe(entries[2]);
    expect(view.itemFor(rowsOf(elements.list)[2]?.querySelector('.purchase-check') ?? null)).toBe(entries[2]);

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

  it('a click on the heading collapses the section: products hidden, aria-expanded="false", marker ▸; a second click expands it', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    view.render(sortShopping(entriesOf('огурцы - 1 кг\nпомидоры - 1 шт\nхлеб - 1 шт')), []);
    const vegetableSection = sectionsOf(elements.list)[0];
    const breadSection = sectionsOf(elements.list)[1];
    const nodes = sectionNodes(vegetableSection ?? document.createElement('li'));
    const toggle = nodes.toggle;
    if (!(toggle instanceof HTMLElement) || !(nodes.list instanceof HTMLElement)) {
      throw new Error('группа не отрисована');
    }

    toggle.click();

    expect(nodes.list.hidden).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    // Строки остаются в разметке — только скрыты; другие группы не затронуты.
    expect(rowsOf(elements.list).length).toBe(3);
    expect(sectionNodes(breadSection ?? document.createElement('li')).list?.hidden).toBe(false);
    expect(sectionNodes(breadSection ?? document.createElement('li')).toggle?.getAttribute('aria-expanded')).toBe('true');

    toggle.click();

    expect(nodes.list.hidden).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    // Значок-стрелка переживает сворачивание: тот же элемент, что был при отрисовке.
    expect(nodes.marker?.firstElementChild?.getAttribute('class')).toBe('icon');
  });

  it('the repeated click of a double-click on the heading does not toggle the section twice', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    view.render(entriesOf('огурцы - 1 кг'), []);
    const nodes = sectionNodes(sectionsOf(elements.list)[0] ?? document.createElement('li'));
    const toggle = nodes.toggle;
    if (!(toggle instanceof HTMLElement)) {
      throw new Error('группа не отрисована');
    }

    toggle.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    expect(nodes.list?.hidden).toBe(true);

    toggle.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 2 }));
    expect(nodes.list?.hidden).toBe(true);
  });

  it('a collapsed section stays collapsed across re-renders; its element and heading are reused', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    view.render(entriesOf('огурцы - 1 кг\nхлеб - 1 шт'), []);
    const section = sectionsOf(elements.list)[0];
    const nodes = sectionNodes(section ?? document.createElement('li'));
    nodes.toggle?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(nodes.list?.hidden).toBe(true);

    view.render(entriesOf('огурцы - 1 кг\nпомидоры - 1 шт\nхлеб - 1 шт'), []);

    expect(sectionsOf(elements.list)[0]).toBe(section);
    expect(sectionNodes(section ?? document.createElement('li')).toggle).toBe(nodes.toggle);
    expect(nodes.list?.hidden).toBe(true);
    expect(nodes.toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(nodes.count?.textContent).toBe('2');
    expect(rowsOf(elements.list).length).toBe(3);
  });

  it('a section that lost its last product disappears collapsed and comes back expanded', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    view.render(entriesOf('огурцы - 1 кг\nхлеб - 1 шт'), []);
    const first = sectionsOf(elements.list)[0];
    sectionNodes(first ?? document.createElement('li')).toggle?.click();
    expect(elements.list.contains(first ?? null)).toBe(true);

    view.render(entriesOf('хлеб - 1 шт'), []);

    expect(elements.list.contains(first ?? null)).toBe(false);
    expect(sectionsOf(elements.list).length).toBe(1);
    expect(sectionNodes(sectionsOf(elements.list)[0] ?? document.createElement('li')).title?.textContent).toBe(
      'Хлебобулочные',
    );

    view.render(entriesOf('огурцы - 1 кг\nхлеб - 1 шт'), []);

    expect(elements.list.contains(first ?? null)).toBe(false);
    expect(sectionNodes(sectionsOf(elements.list)[0] ?? document.createElement('li')).list?.hidden).toBe(false);
  });

  it('collapsing is per section: the other sections stay expanded', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    view.render(entriesOf('огурцы - 1 кг\nхлеб - 1 шт\nмолоко - 5л'), []);
    const sections = sectionsOf(elements.list);

    sectionNodes(sections[1] ?? document.createElement('li')).toggle?.click();

    expect(sections.map((section) => sectionNodes(section).list?.hidden)).toEqual([false, true, false]);
  });

  it('the «Выделить все» button: disabled for an empty list, enabled with products, «Снять выделение» when all are checked', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);

    view.render([], []);
    expect(elements.selectAllButton.disabled).toBe(true);
    expectSelectAll(elements.selectAllButton, 'Выделить все');

    const entries = entriesOf('огурцы - 1 кг\nхлеб - 1 шт');
    view.render(entries, []);
    expect(elements.selectAllButton.disabled).toBe(false);
    expectSelectAll(elements.selectAllButton, 'Выделить все');

    const cucumbers = entries[0];
    if (cucumbers === undefined) {
      throw new Error('продукты не разобрались');
    }
    const oneMarked = updateShoppingItem(entries, cucumbers, { check: true });
    view.render(sortShopping(oneMarked?.items ?? []), []);
    expectSelectAll(elements.selectAllButton, 'Выделить все');

    const allMarked = updateShoppingItem(oneMarked?.items ?? [], entries[1] ?? cucumbers, { check: true });
    view.render(sortShopping(allMarked?.items ?? []), []);
    expect(elements.selectAllButton.disabled).toBe(false);
    expectSelectAll(elements.selectAllButton, 'Снять выделение');
  });

  it('the «Выделить все» icon is rebuilt only when the state changes: a re-render keeps the same icon', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    const entries = entriesOf('огурцы - 1 кг\nхлеб - 1 шт');

    view.render(entries, []);
    const icon = elements.selectAllButton.querySelector('svg');
    expect(icon?.getAttribute('data-icon')).toBe('square');

    view.render(sortShopping(setAllShoppingChecks(entries, false)), []);
    expect(elements.selectAllButton.querySelector('svg')).toBe(icon);

    view.render(sortShopping(setAllShoppingChecks(entries, true)), []);
    expect(elements.selectAllButton.querySelector('svg')).not.toBe(icon);
    expectSelectAll(elements.selectAllButton, 'Снять выделение');
  });

  it('the «Скопировать некупленное» button: disabled for an empty list, enabled while there are unchecked products, disabled when all are checked', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);

    view.render([], []);
    expect(elements.copyButton.disabled).toBe(true);

    const entries = entriesOf('огурцы - 1 кг\nхлеб - 1 шт');
    view.render(sortShopping(entries), []);
    expect(elements.copyButton.disabled).toBe(false);

    const cucumbers = entries[0];
    if (cucumbers === undefined) {
      throw new Error('продукты не разобрались');
    }
    // Отмечен один продукт — копировать ещё есть что.
    const oneMarked = updateShoppingItem(entries, cucumbers, { check: true });
    view.render(sortShopping(oneMarked?.items ?? []), []);
    expect(elements.copyButton.disabled).toBe(false);

    // Отмечены все — копировать нечего.
    const allMarked = updateShoppingItem(oneMarked?.items ?? [], entries[1] ?? cucumbers, { check: true });
    view.render(sortShopping(allMarked?.items ?? []), []);
    expect(elements.copyButton.disabled).toBe(true);

    // Снятие всех отметок возвращает кнопку.
    view.render(sortShopping(setAllShoppingChecks(allMarked?.items ?? [], false)), []);
    expect(elements.copyButton.disabled).toBe(false);
    // Представление кнопку не переименовывает: текст задан в разметке.
    expect(elements.copyButton.textContent).toBe('Скопировать некупленное');
  });

  it('unchecked products of a collapsed section keep the «Скопировать некупленное» button enabled', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);
    const entries = entriesOf('огурцы - 1 кг\nхлеб - 1 шт');
    view.render(sortShopping(entries), []);

    sectionNodes(sectionsOf(elements.list)[0] ?? document.createElement('li')).toggle?.click();
    expect(sectionNodes(sectionsOf(elements.list)[0] ?? document.createElement('li')).list?.hidden).toBe(true);
    // Группа «Овощи» свёрнута, но «огурцы» в ней не куплены.
    expect(elements.copyButton.disabled).toBe(false);

    const cucumbers = entries[0];
    if (cucumbers === undefined) {
      throw new Error('продукты не разобрались');
    }
    // Отмечены продукты обеих групп — свёрнутой в том числе.
    const both = updateShoppingItem(updateShoppingItem(entries, cucumbers, { check: true })?.items ?? [], entries[1] ?? cucumbers, { check: true });
    view.render(sortShopping(both?.items ?? []), []);
    expect(elements.copyButton.disabled).toBe(true);
  });

  it('setCopyNotice: the text is shown as text with the class of its kind; null hides the block', () => {
    const elements = makeElements();
    const view = createShoppingView(elements);

    view.setCopyNotice({ kind: 'info', text: 'Список скопирован' });
    expect(elements.copyNotice.hidden).toBe(false);
    expect(elements.copyNotice.textContent).toBe('Список скопирован');
    expect(elements.copyNotice.className).toBe('notice notice-info shopping-copy-notice');

    view.setCopyNotice({ kind: 'warning', text: '<b>нет доступа</b>' });
    expect(elements.copyNotice.hidden).toBe(false);
    expect(elements.copyNotice.textContent).toBe('<b>нет доступа</b>');
    expect(elements.copyNotice.children.length).toBe(0);
    expect(elements.copyNotice.className).toBe('notice notice-warning shopping-copy-notice');

    view.setCopyNotice(null);
    expect(elements.copyNotice.hidden).toBe(true);
    expect(elements.copyNotice.textContent).toBe('');
  });
});

describe('createShoppingView: empty state', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('shows the empty-state message for an empty list and hides it with a product', () => {
    const elements = makeElements();
    const emptyState = document.createElement('p');
    emptyState.className = 'empty-state';
    emptyState.hidden = true;
    elements.list.after(emptyState);
    const view = createShoppingView({ ...elements, emptyState });

    view.render([], []);
    expect(emptyState.hidden).toBe(false);
    expect(elements.list.children.length).toBe(0);
    expect(elements.list.nextElementSibling).toBe(emptyState);

    view.render(entriesOf('огурцы - 1 кг'), []);
    expect(emptyState.hidden).toBe(true);

    view.render([], []);
    expect(emptyState.hidden).toBe(false);
  });

  it('works without the empty-state element: the list is simply empty', () => {
    const view = createShoppingView(makeElements());

    expect(() => view.render([], [])).not.toThrow();
    expect(document.querySelector('.empty-state')).toBeNull();
  });
});

describe('createShoppingView: delete button, unit field and renaming', () => {
  let elements: ShoppingViewElements;
  let view: ShoppingView;
  // Продукты одного текста: идентификаторы (номера строк) у них разные.
  const entries = entriesOf('огурцы - 1 кг\nхлеб - 1 батон');
  const cucumbers = entries[0]!;
  const bread = entries[1]!;

  function deleteButton(index: number): HTMLButtonElement | null {
    return rowsOf(elements.list)[index]?.querySelector('.purchase-delete') ?? null;
  }

  function renameInput(index: number): HTMLInputElement | null {
    return rowsOf(elements.list)[index]?.querySelector('.purchase-rename') ?? null;
  }

  function key(target: Element, key: string): void {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  }

  beforeEach(() => {
    elements = makeElements();
    view = createShoppingView(elements);
    view.render(sortShopping([cucumbers, bread]), []);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('isDeleteAction is true only for the delete button of a row — and the icon inside it', () => {
    const button = deleteButton(0);
    if (button === null) {
      throw new Error('кнопка «Удалить» не отрисована');
    }

    expect(view.isDeleteAction(button)).toBe(true);
    expect(view.isDeleteAction(button.firstElementChild)).toBe(true);
    expect(view.isDeleteAction(row(elements.list, 0)?.checkbox ?? null)).toBe(false);
    expect(view.isDeleteAction(elements.list)).toBe(false);
    expect(view.isDeleteAction(null)).toBe(false);
  });

  it('isName is true only for the name of a product', () => {
    expect(view.isName(row(elements.list, 0)?.name ?? null)).toBe(true);
    expect(view.isName(row(elements.list, 0)?.checkbox ?? null)).toBe(false);
    expect(view.isName(elements.list.querySelector('.purchase-section-title'))).toBe(false);
  });

  it('beginRename puts the name into a focused field and marks the view as renaming', () => {
    expect(view.isRenaming()).toBe(false);

    view.beginRename(cucumbers);

    expect(view.isRenaming()).toBe(true);
    const input = renameInput(0);
    expect(input?.tagName).toBe('INPUT');
    expect(input?.className).toBe('purchase-rename');
    expect(input?.value).toBe('огурцы');
    expect(input?.getAttribute('aria-label')).toBe('Название продукта');
    expect(row(elements.list, 0)?.name).toBeNull();
    expect(document.activeElement).toBe(input);
  });

  it('Enter reports the trimmed name, ends the edit and moves focus to the checkbox of the same product', () => {
    const listener = vi.fn<(item: ShoppingEntry, name: string) => void>();
    view.onRename(listener);
    view.beginRename(bread);
    const input = renameInput(1);
    if (input === null) {
      throw new Error('поле правки не открылось');
    }
    input.value = '  булочка  ';

    key(input, 'Enter');

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(bread, 'булочка');
    expect(view.isRenaming()).toBe(false);
    expect(renameInput(1)).toBeNull();
    expect(row(elements.list, 1)?.name?.textContent).toBe('хлеб');
    expect(document.activeElement).toBe(row(elements.list, 1)?.checkbox);
  });

  it('Escape cancels: nothing is reported, the former name returns', () => {
    const listener = vi.fn<(item: ShoppingEntry, name: string) => void>();
    view.onRename(listener);
    view.beginRename(cucumbers);
    const input = renameInput(0);
    if (input === null) {
      throw new Error('поле правки не открылось');
    }
    input.value = 'Не сохранится';

    key(input, 'Escape');

    expect(listener).not.toHaveBeenCalled();
    expect(view.isRenaming()).toBe(false);
    expect(row(elements.list, 0)?.name?.textContent).toBe('огурцы');
    expect(document.activeElement).toBe(row(elements.list, 0)?.checkbox);
  });

  it('leaving the field saves the name but does not pull the focus back', () => {
    const listener = vi.fn<(item: ShoppingEntry, name: string) => void>();
    view.onRename(listener);
    view.beginRename(cucumbers);
    const input = renameInput(0);
    if (input === null) {
      throw new Error('поле правки не открылось');
    }
    input.value = 'Огурцы свежие';
    const elsewhere = document.createElement('button');
    document.body.append(elsewhere);
    elsewhere.focus();
    input.dispatchEvent(new Event('blur'));

    expect(listener).toHaveBeenCalledWith(cucumbers, 'Огурцы свежие');
    expect(view.isRenaming()).toBe(false);
    expect(document.activeElement).toBe(elsewhere);
  });

  it('an empty or unchanged name is not reported', () => {
    const listener = vi.fn<(item: ShoppingEntry, name: string) => void>();
    view.onRename(listener);

    view.beginRename(cucumbers);
    const first = renameInput(0);
    if (first === null) {
      throw new Error('поле правки не открылось');
    }
    first.value = '   ';
    key(first, 'Enter');
    expect(listener).not.toHaveBeenCalled();
    expect(view.isRenaming()).toBe(false);

    view.beginRename(cucumbers);
    const second = renameInput(0);
    if (second === null) {
      throw new Error('поле правки не открылось');
    }
    second.value = 'огурцы';
    key(second, 'Enter');
    expect(listener).not.toHaveBeenCalled();
  });

  it('a re-render that drops the renaming product closes the edit', () => {
    const listener = vi.fn<(item: ShoppingEntry, name: string) => void>();
    view.onRename(listener);
    view.beginRename(cucumbers);

    view.render([bread], []);

    expect(view.isRenaming()).toBe(false);
    expect(listener).not.toHaveBeenCalled();
    expect(elements.list.querySelector('.purchase-rename')).toBeNull();
  });

  it('beginRename of a product that is not rendered does nothing', () => {
    view.beginRename({ ...bread, id: 'line-9', line: 9 });

    expect(view.isRenaming()).toBe(false);
  });
});

describe('createShoppingView: «Очистить купленное» button', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  function elementsWithButton(): ShoppingViewElements & { clearCheckedButton: HTMLButtonElement } {
    const elements = makeElements();
    const clearCheckedButton = document.createElement('button');
    clearCheckedButton.type = 'button';
    clearCheckedButton.disabled = true;
    return { ...elements, clearCheckedButton };
  }

  it('is disabled until a product is checked, and again when nothing is checked', () => {
    const elements = elementsWithButton();
    const view = createShoppingView(elements);
    const entries = entriesOf('огурцы - 1 кг\nхлеб - 1 батон');
    const checked = updateShoppingItem(entries, entries[0]!, { check: true });

    view.render(entries, []);
    expect(elements.clearCheckedButton.disabled).toBe(true);

    view.render(sortShopping(checked?.items ?? []), []);
    expect(elements.clearCheckedButton.disabled).toBe(false);

    view.render([], []);
    expect(elements.clearCheckedButton.disabled).toBe(true);
  });

  it('works without the button — as in the former markup', () => {
    const view = createShoppingView(makeElements());

    expect(() => view.render(sortShopping([{ ...cucumber(), check: true }]), [])).not.toThrow();
  });
});

/** Один отмеченный продукт — для проверок без кнопки. */
function cucumber(): ShoppingEntry {
  return entriesOf('огурцы - 1 кг')[0]!;
}
