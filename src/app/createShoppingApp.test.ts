import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { ShoppingApp, ShoppingAppDependencies } from './createShoppingApp';
import { createUndo } from './createUndo';
import type { Undo } from './createUndo';
import type { Ticker } from '../services/ticker';
import type { ToastMessage } from '../ui/toastView';
import { createShoppingApp } from './createShoppingApp';
import type { ShoppingEntry, ShoppingIssue } from '../domain/shopping';
import { parseStoredShopping } from '../domain/shopping';
import type { ServiceFailure, ServiceSuccess } from '../domain/types';
import type { ShoppingNotice, ShoppingView } from '../ui/shoppingView';
import { createShoppingView } from '../ui/shoppingView';

const LIST_TEXT = 'огурцы - 1 кг\nхлеб - 1 шт\nмолоко - 5л';
/** Три продукта одной группы — по алфавиту «лук», «огурцы», «помидоры»: отмеченный уходит в конец группы. */
const GROUP_TEXT = 'огурцы - 1 кг\nпомидоры - 1 шт\nлук - 1 кг';

/** Тикер без таймеров: срок отмены в этих тестах не выходит. */
class SilentTicker implements Ticker {
  schedule(): void {}
  cancel(): void {}
}

/** Сохранённый массив в виде [name, count, unit, check]. */
function rowsOf(text: string | null | undefined): (string | number | boolean)[][] | null {
  if (text === null || text === undefined) {
    return null;
  }
  const stored = parseStoredShopping(text);
  return stored === null ? null : stored.map((item) => [item.name, item.count, item.unit, item.check]);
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

describe('createShoppingApp', () => {
  /** Текст в хранилище: то, что вернёт load. */
  let stored: string | null;
  let storageLoadMock: Mock<() => string | null>;
  let storageSaveMock: Mock<(text: string) => boolean>;
  let viewRenderMock: Mock<(items: readonly ShoppingEntry[], issues: readonly ShoppingIssue[]) => void>;
  let viewItemForMock: Mock<(target: EventTarget | null) => ShoppingEntry | null>;
  let viewFocusCheckMock: Mock<(item: ShoppingEntry) => void>;
  let viewSetStorageWarningMock: Mock<(visible: boolean) => void>;
  let clipboardWriteMock: Mock<(text: string) => Promise<ServiceSuccess | ServiceFailure>>;
  let viewSetCopyNoticeMock: Mock<(notice: ShoppingNotice | null) => void>;
  let copyButton: HTMLButtonElement;
  let input: HTMLTextAreaElement;
  let list: HTMLElement;
  let selectAllButton: HTMLButtonElement;
  let app: ShoppingApp;

  function makeDeps(overrides?: Partial<ShoppingAppDependencies>): ShoppingAppDependencies {
    const view: ShoppingView = {
      render: viewRenderMock,
      itemFor: viewItemForMock,
      focusCheck: viewFocusCheckMock,
      setStorageWarning: viewSetStorageWarningMock,
      setCopyNotice: viewSetCopyNoticeMock,
      isDeleteAction: () => false,
      isName: () => false,
      isRenaming: () => false,
      beginRename: () => undefined,
      onRename: () => undefined,
    };
    const storage = { load: storageLoadMock, save: storageSaveMock };
    return {
      input,
      list,
      selectAllButton,
      copyButton,
      storage,
      clipboard: { writeText: clipboardWriteMock },
      view,
      ...overrides,
    };
  }

  /** Печатает текст в поле — как ввод пользователя. */
  function type(text: string): void {
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /** Событие от элемента строки списка: флажок (change) или поле количества (input). */
  function listEvent(
    type: 'change' | 'input',
    className: 'purchase-check' | 'purchase-count',
    value = '',
    checked = false,
  ): void {
    const field = document.createElement('input');
    field.className = className;
    if (className === 'purchase-check') {
      field.type = 'checkbox';
      field.checked = checked;
    }
    else {
      field.type = 'number';
      field.value = value;
    }
    list.append(field);
    field.dispatchEvent(new Event(type, { bubbles: true }));
    field.remove();
  }

  /** Клик по кнопке «Выделить все». */
  function clickSelectAll(): void {
    selectAllButton.click();
  }

  /** Клик по кнопке «Скопировать некупленное». */
  function clickCopy(): void {
    copyButton.click();
  }

  /** Даёт обещаниям завершиться — дождаться ответа буфера обмена. */
  function settle(): Promise<void> {
    return new Promise((resolve) => {
      globalThis.setTimeout(resolve, 0);
    });
  }

  /** Последний массив, переданный в render, в виде [name, check]. */
  function renderedRows(): (string | boolean)[][] | undefined {
    const last = viewRenderMock.mock.calls[viewRenderMock.mock.calls.length - 1];
    return last === undefined ? undefined : last[0].map((item) => [item.name, item.check]);
  }

  /** Продукт приложения по названию. */
  function item(name: string): ShoppingEntry {
    const found = app.items().find((entry) => entry.name === name);
    if (found === undefined) {
      throw new Error(`продукт «${name}» не найден`);
    }
    return found;
  }

  /** Приложение с настоящим представлением и введённым списком — для кликов по строкам и кнопке. */
  function wiredApp(text = LIST_TEXT): { app: ShoppingApp; copyNotice: HTMLElement } {
    const issues = document.createElement('div');
    const storageWarning = document.createElement('p');
    const copyNotice = document.createElement('p');
    copyNotice.className = 'notice shopping-copy-notice';
    copyNotice.setAttribute('role', 'status');
    copyNotice.hidden = true;
    document.body.append(issues, storageWarning, copyNotice);
    const wired = createShoppingApp(
      makeDeps({ view: createShoppingView({ list, selectAllButton, copyButton, copyNotice, issues, storageWarning }) }),
    );
    wired.start();
    type(text);
    return { app: wired, copyNotice };
  }

  /** Строки продуктов в порядке документа — по группам и подгруппам. */
  function rows(): Element[] {
    return [...list.querySelectorAll('li.purchase')];
  }

  /** Элемент строки списка по классу: '.purchase-name', '.purchase-toggle' и т. п. */
  function rowNode(index: number, className: string): HTMLElement {
    const node = rows()[index]?.querySelector(className);
    if (!(node instanceof HTMLElement)) {
      throw new Error(`в строке ${index} нет ${className}`);
    }
    return node;
  }

  /** Флажок строки списка. */
  function checkboxOf(index: number): HTMLInputElement {
    const checkbox = rows()[index]?.querySelector('.purchase-check');
    if (!(checkbox instanceof HTMLInputElement)) {
      throw new Error(`в строке ${index} нет флажка`);
    }
    return checkbox;
  }

  /** Названия продуктов в порядке строк списка. */
  function names(): (string | null)[] {
    return [...list.querySelectorAll('.purchase-name')].map((node) => node.textContent);
  }

  /** Клик мышью: detail 1 — одиночный, 2 — повторный клик двойного щелчка. */
  function mouseClick(target: Element, detail: number): MouseEvent {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail });
    target.dispatchEvent(event);
    return event;
  }

  beforeEach(() => {
    document.body.innerHTML = '';
    input = document.createElement('textarea');
    list = document.createElement('ul');
    selectAllButton = document.createElement('button');
    selectAllButton.type = 'button';
    copyButton = document.createElement('button');
    copyButton.type = 'button';
    document.body.append(input, list, selectAllButton, copyButton);
    // Хранилище как настоящее: load возвращает то, что последним записал save.
    stored = null;
    storageLoadMock = vi.fn<() => string | null>().mockImplementation(() => stored);
    storageSaveMock = vi
      .fn<(text: string) => boolean>()
      .mockImplementation((text) => {
        stored = text;
        return true;
      });
    viewRenderMock = vi.fn<(items: readonly ShoppingEntry[], issues: readonly ShoppingIssue[]) => void>();
    viewItemForMock = vi.fn<(target: EventTarget | null) => ShoppingEntry | null>().mockReturnValue(null);
    viewFocusCheckMock = vi.fn<(item: ShoppingEntry) => void>();
    viewSetStorageWarningMock = vi.fn<(visible: boolean) => void>();
    clipboardWriteMock = vi.fn<(text: string) => Promise<ServiceSuccess | ServiceFailure>>().mockResolvedValue({ ok: true });
    viewSetCopyNoticeMock = vi.fn<(notice: ShoppingNotice | null) => void>();
    app = createShoppingApp(makeDeps());
  });

  afterEach(() => {
    app.stop();
    document.body.innerHTML = '';
  });

  it('start() fills the field from the saved list and renders products by groups, alphabetically, checked ones after the rest', () => {
    stored = JSON.stringify([
      { name: 'огурцы', count: 1, unit: 'кг', check: true },
      { name: 'хлеб', count: 1, unit: 'шт', check: false },
      { name: 'молоко', count: 5, unit: 'л', check: false },
    ]);

    app.start();

    expect(input.value).toBe('огурцы - 1 кг\nхлеб - 1 шт\nмолоко - 5 л');
    expect(app.items().map((entry) => [entry.id, entry.line, entry.name, entry.check])).toEqual([
      ['line-1', 1, 'огурцы', true],
      ['line-2', 2, 'хлеб', false],
      ['line-3', 3, 'молоко', false],
    ]);
    expect(viewRenderMock).toHaveBeenCalledTimes(1);
    // Группы в своём порядке: овощи, хлебобулочное, животное — здесь по одному продукту.
    expect(viewRenderMock.mock.calls[0]?.[0].map((entry) => entry.name)).toEqual(['огурцы', 'хлеб', 'молоко']);
    expect(viewRenderMock.mock.calls[0]?.[0][0]).toBe(app.items()[0]);
    expect(viewRenderMock.mock.calls[0]?.[1]).toEqual([]);
    expect(storageSaveMock).not.toHaveBeenCalled();
    expect(viewSetStorageWarningMock).not.toHaveBeenCalled();
  });

  it('start() with nothing saved or unreadable storage gives an empty field and list', () => {
    input.value = 'старый текст';
    app.start();
    expect(input.value).toBe('');
    expect(app.items()).toEqual([]);
    expect(viewRenderMock).toHaveBeenCalledWith([], []);
    app.stop();

    stored = '{not json';
    input.value = 'старый текст';
    viewRenderMock.mockClear();
    app.start();
    expect(input.value).toBe('');
    expect(app.items()).toEqual([]);
    expect(viewRenderMock).toHaveBeenCalledWith([], []);
    expect(storageSaveMock).not.toHaveBeenCalled();
  });

  it('typing in the field: products are parsed, saved as an array of {name, count, unit, check} and rendered by groups and alphabetically', () => {
    app.start();
    storageSaveMock.mockClear();
    viewRenderMock.mockClear();

    type('молоко - 5л\nсахар - 1 кг\nбананы - 1 кг');

    // Порядок массива — порядок строк поля; порядок показа — группы (фрукты раньше «Прочего»).
    expect(app.items().map((entry) => entry.name)).toEqual(['молоко', 'сахар', 'бананы']);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(stored).toBe(
      JSON.stringify([
        { name: 'молоко', count: 5, unit: 'л', check: false },
        { name: 'сахар', count: 1, unit: 'кг', check: false },
        { name: 'бананы', count: 1, unit: 'кг', check: false },
      ]),
    );
    expect(viewRenderMock).toHaveBeenCalledTimes(1);
    // В показе — те же объекты в порядке групп: бананы, молоко, сахар.
    expect(viewRenderMock.mock.calls[0]?.[0]).toEqual([app.items()[2], app.items()[0], app.items()[1]]);
    expect(viewRenderMock.mock.calls[0]?.[0].map((entry) => entry.name)).toEqual(['бананы', 'молоко', 'сахар']);
    expect(viewRenderMock.mock.calls[0]?.[1]).toEqual([]);
    expect(viewSetStorageWarningMock).toHaveBeenLastCalledWith(false);
  });

  it('a problem line is passed to the view with its number and is not saved; other lines are', () => {
    app.start();
    viewRenderMock.mockClear();

    type('огурцы - 1 кг\nогурцы 1 кг\nхлеб - 1 шт');

    expect(app.items().map((entry) => [entry.line, entry.name])).toEqual([[1, 'огурцы'], [3, 'хлеб']]);
    expect(rowsOf(stored)).toEqual([
      ['огурцы', 1, 'кг', false],
      ['хлеб', 1, 'шт', false],
    ]);
    expect(viewRenderMock.mock.calls[0]?.[1]).toEqual([
      { line: 2, text: 'огурцы 1 кг', message: expect.stringContaining('название - количество') },
    ]);
  });

  it('clearing the field empties the list and saves an empty array', () => {
    app.start();
    type(LIST_TEXT);

    type('');

    expect(app.items()).toEqual([]);
    expect(stored).toBe('[]');
    expect(viewRenderMock).toHaveBeenLastCalledWith([], []);
  });

  it('the checkbox: a checked product goes to the end of its group, the array keeps the field order, the field text stays', () => {
    app.start();
    type(GROUP_TEXT);
    storageSaveMock.mockClear();
    viewRenderMock.mockClear();
    viewItemForMock.mockReturnValue(item('огурцы'));

    listEvent('change', 'purchase-check', '', true);

    expect(app.items().map((entry) => [entry.name, entry.check])).toEqual([['огурцы', true], ['помидоры', false], ['лук', false]]);
    expect(viewRenderMock).toHaveBeenCalledTimes(1);
    expect(renderedRows()).toEqual([['лук', false], ['помидоры', false], ['огурцы', true]]);
    expect(viewRenderMock.mock.calls[0]?.[0][2]).toBe(app.items()[0]);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(rowsOf(stored)).toEqual([
      ['огурцы', 1, 'кг', true],
      ['помидоры', 1, 'шт', false],
      ['лук', 1, 'кг', false],
    ]);
    expect(input.value).toBe(GROUP_TEXT);
    expect(viewFocusCheckMock).not.toHaveBeenCalled();
  });

  it('a checked product does not leave its group for another one', () => {
    app.start();
    type(LIST_TEXT);
    viewItemForMock.mockReturnValue(item('хлеб'));

    listEvent('change', 'purchase-check', '', true);

    expect(renderedRows()).toEqual([['огурцы', false], ['хлеб', true], ['молоко', false]]);
  });

  it('checking a second product puts it below the first checked one; unchecking returns it to its alphabetical place', () => {
    app.start();
    type(GROUP_TEXT);

    viewItemForMock.mockReturnValue(item('огурцы'));
    listEvent('change', 'purchase-check', '', true);
    expect(renderedRows()).toEqual([['лук', false], ['помидоры', false], ['огурцы', true]]);

    viewItemForMock.mockReturnValue(item('лук'));
    listEvent('change', 'purchase-check', '', true);
    expect(renderedRows()).toEqual([['помидоры', false], ['лук', true], ['огурцы', true]]);

    viewItemForMock.mockReturnValue(item('огурцы'));
    listEvent('change', 'purchase-check', '', false);
    expect(renderedRows()).toEqual([['огурцы', false], ['помидоры', false], ['лук', true]]);
    expect(app.items().map((entry) => entry.name)).toEqual(['огурцы', 'помидоры', 'лук']);
    expect(rowsOf(stored)).toEqual([
      ['огурцы', 1, 'кг', false],
      ['помидоры', 1, 'шт', false],
      ['лук', 1, 'кг', true],
    ]);
  });

  it('when the checkbox had focus, focus moves to the checkbox of the moved product', () => {
    app.start();
    type(LIST_TEXT);
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'purchase-check';
    checkbox.checked = true;
    list.append(checkbox);
    checkbox.focus();
    viewItemForMock.mockImplementation((target) => (target === checkbox ? item('огурцы') : null));

    checkbox.dispatchEvent(new Event('change', { bubbles: true }));

    expect(viewFocusCheckMock).toHaveBeenCalledTimes(1);
    expect(viewFocusCheckMock).toHaveBeenCalledWith(app.items()[0]);
  });

  it('a click in the list outside product rows does nothing', () => {
    app.start();
    type(LIST_TEXT);
    storageSaveMock.mockClear();
    viewRenderMock.mockClear();
    viewItemForMock.mockReturnValue(null);

    listEvent('change', 'purchase-check', '', true);
    listEvent('input', 'purchase-count', '3');

    expect(storageSaveMock).not.toHaveBeenCalled();
    expect(viewRenderMock).not.toHaveBeenCalled();
  });

  it('the count input: a new amount changes the product, its line in the field and the storage; the list is not redrawn', () => {
    app.start();
    type('огурцы - 1 кг\n  \nхлеб - 1 шт\nогурцы 1 кг');
    storageSaveMock.mockClear();
    viewRenderMock.mockClear();
    viewItemForMock.mockReturnValue(item('хлеб'));

    listEvent('input', 'purchase-count', '3');

    expect(app.items().map((entry) => [entry.name, entry.count])).toEqual([['огурцы', 1], ['хлеб', 3]]);
    expect(input.value).toBe('огурцы - 1 кг\n  \nхлеб - 3 шт\nогурцы 1 кг');
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(rowsOf(stored)).toEqual([
      ['огурцы', 1, 'кг', false],
      ['хлеб', 3, 'шт', false],
    ]);
    expect(viewRenderMock).not.toHaveBeenCalled();
  });

  it('the count input can be edited again in the same row: the view still holds the object from the last render', () => {
    app.start();
    type('огурцы - 1 кг');
    viewItemForMock.mockReturnValue(app.items()[0] ?? null);

    listEvent('input', 'purchase-count', '2');
    listEvent('input', 'purchase-count', '0.5');

    expect(app.items()[0]?.count).toBe(0.5);
    expect(input.value).toBe('огурцы - 0.5 кг');
    expect(stored).toBe(JSON.stringify([{ name: 'огурцы', count: 0.5, unit: 'кг', check: false }]));
  });

  it('an empty or negative count input is ignored until the amount is valid', () => {
    app.start();
    type('огурцы - 1 кг');
    storageSaveMock.mockClear();
    viewItemForMock.mockReturnValue(app.items()[0] ?? null);

    listEvent('input', 'purchase-count', '');
    listEvent('input', 'purchase-count', '-2');
    expect(app.items()[0]?.count).toBe(1);
    expect(storageSaveMock).not.toHaveBeenCalled();

    listEvent('input', 'purchase-count', '0');
    expect(app.items()[0]?.count).toBe(0);
    expect(input.value).toBe('огурцы - 0 кг');
  });

  it('a count change on a product does not lose its check, and editing the field keeps checks by name', () => {
    app.start();
    type(LIST_TEXT);
    viewItemForMock.mockReturnValue(item('молоко'));
    listEvent('change', 'purchase-check', '', true);
    listEvent('input', 'purchase-count', '2');
    expect(app.items().map((entry) => [entry.name, entry.count, entry.check])).toEqual([
      ['огурцы', 1, false],
      ['хлеб', 1, false],
      ['молоко', 2, true],
    ]);
    expect(input.value).toBe('огурцы - 1 кг\nхлеб - 1 шт\nмолоко - 2 л');

    type('хлеб - 1 шт\nмолоко - 2 л\nогурцы свежие - 1 кг');

    expect(app.items().map((entry) => [entry.name, entry.check])).toEqual([['хлеб', false], ['молоко', true], ['огурцы свежие', false]]);
    expect(rowsOf(stored)).toEqual([
      ['хлеб', 1, 'шт', false],
      ['молоко', 2, 'л', true],
      ['огурцы свежие', 1, 'кг', false],
    ]);
  });

  it('«Выделить все»: a click marks every product, saves and renders them checked; the field text stays', () => {
    app.start();
    type(LIST_TEXT);
    storageSaveMock.mockClear();
    viewRenderMock.mockClear();

    clickSelectAll();

    expect(app.items().map((entry) => [entry.name, entry.check])).toEqual([['огурцы', true], ['хлеб', true], ['молоко', true]]);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(rowsOf(stored)).toEqual([
      ['огурцы', 1, 'кг', true],
      ['хлеб', 1, 'шт', true],
      ['молоко', 5, 'л', true],
    ]);
    expect(viewRenderMock).toHaveBeenCalledTimes(1);
    expect(renderedRows()).toEqual([['огурцы', true], ['хлеб', true], ['молоко', true]]);
    expect(viewRenderMock.mock.calls[0]?.[0][0]).toBe(app.items()[0]);
    expect(input.value).toBe(LIST_TEXT);
  });

  it('«Выделить все» again removes all the marks', () => {
    app.start();
    type(LIST_TEXT);
    clickSelectAll();
    storageSaveMock.mockClear();
    viewRenderMock.mockClear();

    clickSelectAll();

    expect(app.items().map((entry) => entry.check)).toEqual([false, false, false]);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(rowsOf(stored)).toEqual([
      ['огурцы', 1, 'кг', false],
      ['хлеб', 1, 'шт', false],
      ['молоко', 5, 'л', false],
    ]);
    expect(renderedRows()).toEqual([['огурцы', false], ['хлеб', false], ['молоко', false]]);
  });

  it('with some products already marked the click marks the rest; with everything marked it unmarks everything', () => {
    app.start();
    type(GROUP_TEXT);
    viewItemForMock.mockReturnValue(item('огурцы'));
    listEvent('change', 'purchase-check', '', true);

    clickSelectAll();
    expect(app.items().map((entry) => [entry.name, entry.check])).toEqual([['огурцы', true], ['помидоры', true], ['лук', true]]);
    expect(renderedRows()).toEqual([['лук', true], ['огурцы', true], ['помидоры', true]]);

    clickSelectAll();
    expect(app.items().map((entry) => entry.check)).toEqual([false, false, false]);
  });

  it('«Выделить все» on an empty list and before start() changes nothing', () => {
    clickSelectAll();
    expect(storageSaveMock).not.toHaveBeenCalled();

    clickCopy();
    expect(clipboardWriteMock).not.toHaveBeenCalled();
    expect(viewSetCopyNoticeMock).not.toHaveBeenCalled();

    app.start();
    viewRenderMock.mockClear();
    clickSelectAll();

    expect(app.items()).toEqual([]);
    expect(storageSaveMock).not.toHaveBeenCalled();
    expect(viewRenderMock).not.toHaveBeenCalled();
  });

  it('«Скопировать некупленное»: a click writes the unchecked products as text in display order — one line «name - count unit» each; nothing is saved or redrawn', async () => {
    app.start();
    type('огурцы - 1 кг\nхлеб - 1 шт\nмолоко - 5л\nбананы - 1 кг');
    viewItemForMock.mockReturnValue(item('хлеб'));
    listEvent('change', 'purchase-check', '', true);

    storageSaveMock.mockClear();
    viewRenderMock.mockClear();
    clickCopy();

    // Порядок показа: овощи, фрукты, животное; отмеченный хлеб не входит.
    expect(clipboardWriteMock).toHaveBeenCalledTimes(1);
    expect(clipboardWriteMock).toHaveBeenCalledWith('огурцы - 1 кг\nбананы - 1 кг\nмолоко - 5 л');

    await settle();

    expect(viewSetCopyNoticeMock).toHaveBeenCalledWith({
      kind: 'info',
      text: 'Некупленные продукты скопированы в буфер обмена',
    });
    expect(storageSaveMock).not.toHaveBeenCalled();
    expect(viewRenderMock).not.toHaveBeenCalled();
    expect(input.value).toBe('огурцы - 1 кг\nхлеб - 1 шт\nмолоко - 5л\nбананы - 1 кг');
    expect(app.items().map((entry) => [entry.name, entry.check])).toEqual([
      ['огурцы', false],
      ['хлеб', true],
      ['молоко', false],
      ['бананы', false],
    ]);
  });

  it('the copied count is the current one: an amount edited in the row without redrawing goes to the clipboard', async () => {
    app.start();
    type('огурцы - 1 кг\nхлеб - 1 шт');
    viewItemForMock.mockReturnValue(item('огурцы'));
    listEvent('input', 'purchase-count', '3');

    clickCopy();

    expect(clipboardWriteMock).toHaveBeenCalledTimes(1);
    expect(clipboardWriteMock).toHaveBeenCalledWith('огурцы - 3 кг\nхлеб - 1 шт');
  });

  it('nothing to copy: an empty list or everything checked → the clipboard is not asked and no message is shown', async () => {
    app.start();
    storageSaveMock.mockClear();
    viewRenderMock.mockClear();
    clipboardWriteMock.mockClear();

    clickCopy();

    expect(clipboardWriteMock).not.toHaveBeenCalled();
    expect(viewSetCopyNoticeMock).not.toHaveBeenCalled();

    type(GROUP_TEXT);
    clickSelectAll();
    clipboardWriteMock.mockClear();

    clickCopy();

    expect(clipboardWriteMock).not.toHaveBeenCalled();
    expect(viewSetCopyNoticeMock).not.toHaveBeenCalled();
  });

  it('the browser refuses → a warning message, the list is unchanged', async () => {
    clipboardWriteMock.mockResolvedValueOnce({ ok: false, error: { code: 'NotAllowedError', message: 'denied', network: false } });
    app.start();
    type(LIST_TEXT);

    clickCopy();
    await settle();

    expect(viewSetCopyNoticeMock).toHaveBeenLastCalledWith({
      kind: 'warning',
      text: 'Список не скопирован: нет доступа к буферу обмена',
    });
    expect(app.items().map((entry) => entry.check)).toEqual([false, false, false]);
  });

  it('stop() while the clipboard is still writing → the answer is not shown', async () => {
    // Ответ буфера обмена отложен: его дают тогда, когда приложение уже остановлено.
    const answer: { resolve: (result: ServiceSuccess | ServiceFailure) => void } = { resolve: () => undefined };
    clipboardWriteMock.mockReturnValueOnce(
      new Promise((resolve) => {
        answer.resolve = resolve;
      }),
    );
    app.start();
    type(LIST_TEXT);

    clickCopy();
    expect(clipboardWriteMock).toHaveBeenCalledTimes(1);
    app.stop();
    answer.resolve({ ok: true });
    await settle();

    expect(viewSetCopyNoticeMock).not.toHaveBeenCalled();
  });

  it('refresh(): nothing changes while the storage holds what this app last wrote, problem lines included', () => {
    stored = JSON.stringify([{ name: 'огурцы', count: 1, unit: 'кг', check: false }]);
    app.start();
    type('огурцы - 2 кг\nопечатка');
    storageSaveMock.mockClear();
    viewRenderMock.mockClear();
    const loads = storageLoadMock.mock.calls.length;

    app.refresh();

    expect(storageLoadMock.mock.calls.length).toBe(loads + 1);
    expect(viewRenderMock).not.toHaveBeenCalled();
    expect(storageSaveMock).not.toHaveBeenCalled();
    expect(input.value).toBe('огурцы - 2 кг\nопечатка');
    expect(app.items().length).toBe(1);
  });

  it('refresh(): a list changed outside the app is read back into the field and the list', () => {
    app.start();
    type(LIST_TEXT);
    viewRenderMock.mockClear();
    storageSaveMock.mockClear();
    stored = JSON.stringify([
      { name: 'бананы', count: 2, unit: 'кг', check: true },
      { name: 'яйца', count: 10, unit: '', check: false },
    ]);

    app.refresh();

    expect(input.value).toBe('бананы - 2 кг\nяйца - 10');
    expect(app.items().map((entry) => entry.name)).toEqual(['бананы', 'яйца']);
    // Фрукты раньше «Мясного»: отмеченные бананы не опускаются ниже яиц из другой группы.
    expect(renderedRows()).toEqual([['бананы', true], ['яйца', false]]);
    expect(storageSaveMock).not.toHaveBeenCalled();

    stored = null;
    app.refresh();
    expect(input.value).toBe('');
    expect(app.items()).toEqual([]);
  });

  it('refresh(): after a failed save the in-memory list is kept — the storage does not have it', () => {
    app.start();
    storageSaveMock.mockReturnValue(false);
    type(LIST_TEXT);
    viewRenderMock.mockClear();

    app.refresh();

    expect(input.value).toBe(LIST_TEXT);
    expect(app.items().length).toBe(3);
    expect(viewRenderMock).not.toHaveBeenCalled();
    expect(viewSetStorageWarningMock).toHaveBeenLastCalledWith(true);
  });

  it('refresh() before start() does nothing', () => {
    stored = JSON.stringify([{ name: 'огурцы', count: 1, unit: 'кг', check: false }]);

    app.refresh();

    expect(storageLoadMock).not.toHaveBeenCalled();
    expect(viewRenderMock).not.toHaveBeenCalled();
  });

  it('storage.save returning false → view.setStorageWarning(true); the next success → false', () => {
    app.start();
    storageSaveMock.mockReturnValue(false);
    type('огурцы - 1 кг');
    expect(viewSetStorageWarningMock).toHaveBeenLastCalledWith(true);

    storageSaveMock.mockImplementation((text) => {
      stored = text;
      return true;
    });
    type('хлеб - 1 шт');
    expect(viewSetStorageWarningMock).toHaveBeenLastCalledWith(false);
  });

  it('stop(): typing, checkbox, count and «Выделить все» events no longer change anything; start() restores the list again', () => {
    stored = JSON.stringify([{ name: 'огурцы', count: 1, unit: 'кг', check: false }]);
    app.start();
    app.stop();
    viewRenderMock.mockClear();
    storageSaveMock.mockClear();
    clipboardWriteMock.mockClear();
    viewItemForMock.mockImplementation(() => app.items()[0] ?? null);

    type('хлеб - 1 шт');
    listEvent('change', 'purchase-check', '', true);
    listEvent('input', 'purchase-count', '5');
    clickSelectAll();
    clickCopy();

    expect(app.items().map((entry) => [entry.name, entry.check, entry.count])).toEqual([['огурцы', false, 1]]);
    expect(viewRenderMock).not.toHaveBeenCalled();
    expect(storageSaveMock).not.toHaveBeenCalled();
    expect(clipboardWriteMock).not.toHaveBeenCalled();

    app.start();
    expect(viewRenderMock).toHaveBeenCalledTimes(1);
    expect(renderedRows()).toEqual([['огурцы', false]]);
  });

  it('calling start() twice does not duplicate subscriptions', () => {
    app.start();
    app.start();
    storageSaveMock.mockClear();

    type('огурцы - 1 кг');
    expect(storageSaveMock).toHaveBeenCalledTimes(1);

    storageSaveMock.mockClear();
    clickSelectAll();
    expect(storageSaveMock).toHaveBeenCalledTimes(1);

    // «Выделить все» уже отметил продукт — снимаем отметку, чтобы было что копировать.
    clickSelectAll();
    clipboardWriteMock.mockClear();
    clickCopy();
    expect(clipboardWriteMock).toHaveBeenCalledTimes(1);
    expect(clipboardWriteMock).toHaveBeenCalledWith('огурцы - 1 кг');
  });

  it('with the real view: the list is grouped and sorted, the checkbox moves the product to the end of its group, the count field edits the field line', () => {
    const wired = wiredApp('огурцы - 1 кг\nпомидоры - 1 шт\nлук - 1 кг\nмолоко - 5л');
    expect([...list.children].map((child) => child.className)).toEqual(['purchase-section', 'purchase-section']);
    expect(names()).toEqual(['лук', 'огурцы', 'помидоры', 'молоко']);

    const onion = checkboxOf(0);
    onion.click();

    expect(names()).toEqual(['огурцы', 'помидоры', 'лук', 'молоко']);
    expect(rows()[2]?.className).toBe('purchase done');
    expect(rows()[2]?.querySelector('.purchase-check')).toBe(onion);
    expect(onion.checked).toBe(true);
    expect(stored).toBe(
      JSON.stringify([
        { name: 'огурцы', count: 1, unit: 'кг', check: false },
        { name: 'помидоры', count: 1, unit: 'шт', check: false },
        { name: 'лук', count: 1, unit: 'кг', check: true },
        { name: 'молоко', count: 5, unit: 'л', check: false },
      ]),
    );
    expect(input.value).toBe('огурцы - 1 кг\nпомидоры - 1 шт\nлук - 1 кг\nмолоко - 5л');

    const milkCount = rows()[3]?.querySelector('.purchase-count');
    if (!(milkCount instanceof HTMLInputElement)) {
      throw new Error('поле количества не найдено');
    }
    milkCount.value = '3';
    milkCount.dispatchEvent(new Event('input', { bubbles: true }));

    expect(input.value).toBe('огурцы - 1 кг\nпомидоры - 1 шт\nлук - 1 кг\nмолоко - 3 л');
    expect(rows()[3]?.querySelector('.purchase-count')).toBe(milkCount);

    wired.app.stop();
  });

  it('with the real view: a click on the product name marks it like a click on the checkbox; a second click unmarks', () => {
    const wired = wiredApp(GROUP_TEXT);

    rowNode(0, '.purchase-name').click();

    expect(names()).toEqual(['огурцы', 'помидоры', 'лук']);
    expect(rows()[2]?.className).toBe('purchase done');
    expect(checkboxOf(2).checked).toBe(true);
    expect(stored).toBe(
      JSON.stringify([
        { name: 'огурцы', count: 1, unit: 'кг', check: false },
        { name: 'помидоры', count: 1, unit: 'шт', check: false },
        { name: 'лук', count: 1, unit: 'кг', check: true },
      ]),
    );
    expect(input.value).toBe(GROUP_TEXT);

    rowNode(2, '.purchase-name').click();

    expect(names()).toEqual(['лук', 'огурцы', 'помидоры']);
    expect(rows()[0]?.className).toBe('purchase');
    expect(checkboxOf(0).checked).toBe(false);
    expect(wired.app.items().find((entry) => entry.name === 'лук')?.check).toBe(false);

    wired.app.stop();
  });

  it('with the real view: a click on the label itself — the row fields above and below the checkbox — marks the product', () => {
    const wired = wiredApp(GROUP_TEXT);

    rowNode(1, '.purchase-toggle').click();

    expect(names()).toEqual(['лук', 'помидоры', 'огурцы']);
    expect(rows()[2]?.className).toBe('purchase done');
    expect(checkboxOf(2).checked).toBe(true);
    expect(wired.app.items().find((entry) => entry.name === 'огурцы')?.check).toBe(true);

    wired.app.stop();
  });

  it('with the real view: the repeated click of a double-click on the name marks the product once', () => {
    const wired = wiredApp(GROUP_TEXT);
    storageSaveMock.mockClear();

    mouseClick(rowNode(0, '.purchase-name'), 1);
    expect(names()).toEqual(['огурцы', 'помидоры', 'лук']);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);

    // Второй клик двойного щелчка попадает уже на другую строку: «огурцы» остаются неотмеченными.
    const repeated = mouseClick(rowNode(0, '.purchase-name'), 2);

    expect(repeated.defaultPrevented).toBe(true);
    expect(names()).toEqual(['огурцы', 'помидоры', 'лук']);
    expect(checkboxOf(0).checked).toBe(false);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);

    wired.app.stop();
  });

  it('with the real view: the repeated click of a double-click on the checkbox itself does not toggle it back', () => {
    const wired = wiredApp(GROUP_TEXT);
    storageSaveMock.mockClear();

    checkboxOf(0).click();
    expect(checkboxOf(2).checked).toBe(true);

    const repeated = mouseClick(checkboxOf(2), 2);

    expect(repeated.defaultPrevented).toBe(true);
    expect(checkboxOf(2).checked).toBe(true);
    expect(names()).toEqual(['огурцы', 'помидоры', 'лук']);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);

    wired.app.stop();
  });

  it('with the real view: a click that finishes selecting text inside the list does not mark the product; a selection elsewhere does not block', () => {
    const wired = wiredApp(GROUP_TEXT);
    storageSaveMock.mockClear();
    const selection = document.getSelection();
    if (selection === null) {
      throw new Error('selection unavailable');
    }
    const name = rowNode(0, '.purchase-name');
    const text = name.firstChild;
    if (text === null) {
      throw new Error('у названия нет текста');
    }

    selection.setBaseAndExtent(text, 0, text, 2);
    mouseClick(name, 1);
    expect(names()).toEqual(['лук', 'огурцы', 'помидоры']);
    expect(checkboxOf(0).checked).toBe(false);
    expect(storageSaveMock).not.toHaveBeenCalled();

    const outside = document.createTextNode('текст вне списка');
    document.body.append(outside);
    selection.setBaseAndExtent(outside, 0, outside, 5);
    mouseClick(name, 1);
    expect(names()).toEqual(['огурцы', 'помидоры', 'лук']);
    expect(checkboxOf(2).checked).toBe(true);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);

    selection.removeAllRanges();

    wired.app.stop();
  });

  it('with the real view: «Выделить все» is disabled for an empty list and enabled once there are products', () => {
    const wired = wiredApp('');
    expect(selectAllButton.disabled).toBe(true);
    expectSelectAll(selectAllButton, 'Выделить все');

    type(GROUP_TEXT);

    expect(selectAllButton.disabled).toBe(false);
    expectSelectAll(selectAllButton, 'Выделить все');

    wired.app.stop();
  });

  it('with the real view: the button marks all the rows, reads «Снять выделение», and the second click unmarks them', () => {
    const wired = wiredApp(GROUP_TEXT);
    storageSaveMock.mockClear();

    clickSelectAll();

    expect(names()).toEqual(['лук', 'огурцы', 'помидоры']);
    expect(rows().map((li) => li.className)).toEqual(['purchase done', 'purchase done', 'purchase done']);
    expect(rows().map((li) => (li.querySelector('.purchase-check') as HTMLInputElement | null)?.checked)).toEqual([
      true,
      true,
      true,
    ]);
    expectSelectAll(selectAllButton, 'Снять выделение');
    expect(selectAllButton.disabled).toBe(false);
    expect(storageSaveMock).toHaveBeenCalledTimes(1);
    expect(rowsOf(stored)).toEqual([
      ['огурцы', 1, 'кг', true],
      ['помидоры', 1, 'шт', true],
      ['лук', 1, 'кг', true],
    ]);
    expect(input.value).toBe(GROUP_TEXT);

    clickSelectAll();

    expect(rows().map((li) => li.className)).toEqual(['purchase', 'purchase', 'purchase']);
    expectSelectAll(selectAllButton, 'Выделить все');
    expect(rowsOf(stored)).toEqual([
      ['огурцы', 1, 'кг', false],
      ['помидоры', 1, 'шт', false],
      ['лук', 1, 'кг', false],
    ]);

    wired.app.stop();
  });

  it('with the real view: unchecking one row by hand turns the button back into «Выделить все»; «Выделить все» keeps a collapsed group collapsed', () => {
    const wired = wiredApp(GROUP_TEXT);
    clickSelectAll();
    expectSelectAll(selectAllButton, 'Снять выделение');

    checkboxOf(0).click();

    expectSelectAll(selectAllButton, 'Выделить все');
    expect(names()).toEqual(['лук', 'огурцы', 'помидоры']);

    const heading = list.querySelector('.purchase-section-toggle');
    if (!(heading instanceof HTMLElement)) {
      throw new Error('заголовок группы не отрисован');
    }
    heading.click();
    const nested = list.querySelector('.purchase-section-list');
    if (!(nested instanceof HTMLElement)) {
      throw new Error('список группы не отрисован');
    }
    expect(nested.hidden).toBe(true);

    clickSelectAll();

    expectSelectAll(selectAllButton, 'Снять выделение');
    expect(names()).toEqual(['лук', 'огурцы', 'помидоры']);
    expect(rows().map((li) => li.className)).toEqual(['purchase done', 'purchase done', 'purchase done']);
    // Свернуть-развернуть — состояние показа: кнопка его не сбрасывает.
    expect(list.querySelector('.purchase-section-list')).toBe(nested);
    expect(nested.hidden).toBe(true);

    wired.app.stop();
  });

  it('with the real view: the copy button is disabled for an empty list, enabled with unchecked products, disabled after «Выделить все», enabled again after unchecking a row; the message appears in the notice block', async () => {
    const wired = wiredApp('');
    expect(copyButton.disabled).toBe(true);

    type(GROUP_TEXT);
    expect(copyButton.disabled).toBe(false);

    clickSelectAll();
    expect(copyButton.disabled).toBe(true);

    checkboxOf(0).click();
    expect(copyButton.disabled).toBe(false);

    clickCopy();
    await settle();

    // Отметка снята только с «лука» — он и уходит в буфер обмена.
    expect(wired.copyNotice.hidden).toBe(false);
    expect(wired.copyNotice.className).toBe('notice notice-info shopping-copy-notice');
    expect(wired.copyNotice.textContent).toBe('Некупленные продукты скопированы в буфер обмена');
    expect(clipboardWriteMock).toHaveBeenLastCalledWith('лук - 1 кг');

    wired.app.stop();
  });
});

describe('createShoppingApp: undo', () => {
  let stored: string | null;
  let input: HTMLTextAreaElement;
  let list: HTMLElement;
  let selectAllButton: HTMLButtonElement;
  let copyButton: HTMLButtonElement;
  let renderMock: Mock<(items: readonly ShoppingEntry[], issues: readonly ShoppingIssue[]) => void>;
  // Настоящая отмена с записывающим тостом: так проверяются и тексты, и срок действия.
  let toastShow: Mock<(message: ToastMessage) => void>;
  let undo: Undo;
  let app: ShoppingApp;

  function makeDeps(): ShoppingAppDependencies {
    return {
      input,
      list,
      selectAllButton,
      copyButton,
      storage: {
        load: () => stored,
        save: (text) => {
          stored = text;
          return true;
        },
      },
      clipboard: { writeText: async () => ({ ok: true }) },
      view: {
        render: renderMock,
        itemFor: () => null,
        focusCheck: () => undefined,
        setStorageWarning: () => undefined,
        setCopyNotice: () => undefined,
      isDeleteAction: () => false,
      isName: () => false,
      isRenaming: () => false,
      beginRename: () => undefined,
      onRename: () => undefined,
      },
    };
  }

  function startApp(withUndo: boolean): ShoppingApp {
    const deps = makeDeps();
    const created = createShoppingApp(withUndo ? { ...deps, undo } : deps);
    created.start();
    return created;
  }

  /** Печатает текст в поле — как ввод пользователя. */
  function type(text: string): void {
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /** Отметки продуктов в хранилище — в порядке строк. */
  function storedChecks(): boolean[] {
    const items = stored === null ? null : parseStoredShopping(stored);
    return items === null ? [] : items.map((item) => item.check);
  }

  /** Тексты тостов отмены в порядке показа. */
  function undoLabels(): string[] {
    return toastShow.mock.calls.map((call) => call[0].text);
  }

  /** Действие «Отменить» последнего тоста — как нажатие его кнопки. */
  function clickUndoAction(): void {
    toastShow.mock.calls.at(-1)?.[0].onAction?.();
  }

  beforeEach(() => {
    document.body.innerHTML = '';
    input = document.createElement('textarea');
    list = document.createElement('ul');
    selectAllButton = document.createElement('button');
    copyButton = document.createElement('button');
    document.body.append(input, list, selectAllButton, copyButton);
    stored = null;
    renderMock = vi.fn<(items: readonly ShoppingEntry[], issues: readonly ShoppingIssue[]) => void>();
    toastShow = vi.fn<(message: ToastMessage) => void>();
    undo = createUndo({ show: toastShow, hide: () => undefined }, { ticker: new SilentTicker() });
    app = startApp(true);
    type(LIST_TEXT);
  });

  afterEach(() => {
    app.stop();
  });

  it('«select all» offers undo; the toast button returns the checks, the field text and the storage', () => {
    const textBefore = input.value;

    selectAllButton.click();

    expect(storedChecks()).toEqual([true, true, true]);
    expect(undoLabels()).toEqual(['Все продукты отмечены']);
    expect(toastShow.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ actionLabel: 'Отменить', durationMs: 7000 }));

    clickUndoAction();

    expect(storedChecks()).toEqual([false, false, false]);
    expect(input.value).toBe(textBefore);
    expect(renderMock).toHaveBeenLastCalledWith(expect.anything(), []);
    expect(undo.canUndo()).toBe(false);
  });

  it('«unselect all» offers its own undo label', () => {
    selectAllButton.click();
    selectAllButton.click();

    expect(undoLabels()).toEqual(['Все продукты отмечены', 'Все отметки сняты']);
    expect(storedChecks()).toEqual([false, false, false]);
  });

  it('an empty list offers nothing to undo', () => {
    app.stop();
    stored = null;
    app = startApp(true);

    selectAllButton.click();

    expect(undoLabels()).toEqual([]);
  });

  it('undo after a restart does nothing: the list was reloaded from the storage', () => {
    selectAllButton.click();
    app.stop();
    app = startApp(true);
    const storedBefore = stored;

    clickUndoAction();

    expect(stored).toBe(storedBefore);
    expect(storedChecks()).toEqual([true, true, true]);
    expect(undo.undo()).toBe(false);
  });

  it('works without undo connected', () => {
    app.stop();
    app = startApp(false);

    selectAllButton.click();

    expect(storedChecks()).toEqual([true, true, true]);
    expect(undoLabels()).toEqual([]);
  });
});

describe('createShoppingApp: delete, units, renaming and «Очистить купленное» with the real view', () => {
  let stored: string | null;
  let input: HTMLTextAreaElement;
  let list: HTMLElement;
  let selectAllButton: HTMLButtonElement;
  let copyButton: HTMLButtonElement;
  let clearCheckedButton: HTMLButtonElement;
  let toastShow: Mock<(message: ToastMessage) => void>;
  let undo: Undo;
  let app: ShoppingApp;

  const TEXT = 'огурцы - 1 кг\nмолоко - 2 л\nхлеб - 1 батон\nсахар - 0,5 кг';

  function rows(): Element[] {
    return [...list.querySelectorAll('li.purchase')];
  }

  /** Строка продукта по названию — и пока название правится (тогда в строке поле с тем же текстом). */
  function rowOf(name: string): Element {
    const found = rows().find(
      (row) =>
        row.querySelector('.purchase-name')?.textContent === name ||
        row.querySelector<HTMLInputElement>('.purchase-rename')?.value === name,
    );
    if (found === undefined) {
      throw new Error(`строка «${name}» не отрисована`);
    }
    return found;
  }

  function deleteButtonOf(name: string): HTMLButtonElement {
    return rowOf(name).querySelector<HTMLButtonElement>('.purchase-delete') ?? (() => { throw new Error('нет кнопки'); })();
  }

  function click(target: Element, detail = 1): void {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));
  }

  function doubleClick(target: Element): void {
    target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, detail: 2 }));
  }

  function key(target: Element, key: string): void {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  }

  /** Событие от поля строки: change у единиц, input у количества. */
  function fieldEvent(name: string, className: 'purchase-unit' | 'purchase-count', value: string): void {
    const field = rowOf(name).querySelector<HTMLInputElement>(`.${className}`);
    if (field === null) {
      throw new Error(`в строке «${name}» нет поля .${className}`);
    }
    field.value = value;
    field.dispatchEvent(new Event(className === 'purchase-unit' ? 'change' : 'input', { bubbles: true }));
  }

  function savedRows(): (string | number | string | boolean)[][] {
    const items = stored === null ? null : parseStoredShopping(stored);
    return items === null ? [] : items.map((item) => [item.name, item.count, item.unit, item.check]);
  }

  function undoLabels(): string[] {
    return toastShow.mock.calls.map((call) => call[0].text);
  }

  function startApp(): ShoppingApp {
    const issues = document.createElement('div');
    const storageWarning = document.createElement('p');
    const copyNotice = document.createElement('p');
    document.body.append(issues, storageWarning, copyNotice);
    list.replaceChildren();
    const created = createShoppingApp({
      input,
      list,
      selectAllButton,
      copyButton,
      clearCheckedButton,
      storage: {
        load: () => stored,
        save: (text) => {
          stored = text;
          return true;
        },
      },
      clipboard: { writeText: async () => ({ ok: true }) },
      undo,
      view: createShoppingView({
        list,
        selectAllButton,
        copyButton,
        copyNotice,
        issues,
        storageWarning,
        clearCheckedButton,
      }),
    });
    created.start();
    return created;
  }

  /** Печатает текст в поле — как ввод пользователя. */
  function type(text: string): void {
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  beforeEach(() => {
    document.body.innerHTML = '';
    input = document.createElement('textarea');
    list = document.createElement('ul');
    selectAllButton = document.createElement('button');
    copyButton = document.createElement('button');
    clearCheckedButton = document.createElement('button');
    document.body.append(input, list, selectAllButton, copyButton, clearCheckedButton);
    stored = null;
    toastShow = vi.fn<(message: ToastMessage) => void>();
    undo = createUndo({ show: toastShow, hide: () => undefined }, { ticker: new SilentTicker() });
    app = startApp();
    type(TEXT);
  });

  afterEach(() => {
    app.stop();
    document.body.innerHTML = '';
  });

  it('«Удалить» in a row removes the line from the field text and the product from the storage', () => {
    click(deleteButtonOf('молоко'));

    expect(input.value).toBe('огурцы - 1 кг\nхлеб - 1 батон\nсахар - 0,5 кг');
    expect(app.items().map((item) => item.name)).toEqual(['огурцы', 'хлеб', 'сахар']);
    expect(savedRows().map((row) => row[0])).toEqual(['огурцы', 'хлеб', 'сахар']);
    expect(rows().length).toBe(3);
    expect(undoLabels()).toEqual(['Продукт удалён: молоко']);
  });

  it('undo returns the deleted product with its line in place', () => {
    click(deleteButtonOf('молоко'));
    const textBefore = TEXT;

    toastShow.mock.calls.at(-1)?.[0].onAction?.();

    expect(input.value).toBe(textBefore);
    expect(app.items().map((item) => item.name)).toEqual(['огурцы', 'молоко', 'хлеб', 'сахар']);
  });

  it('after a delete the focus moves to the checkbox of the product that took its place', () => {
    const button = deleteButtonOf('молоко');
    button.focus();

    click(button);

    expect(document.activeElement).toBe(rowOf('хлеб').querySelector('.purchase-check'));
  });

  it('after deleting the last line the focus moves to the product of the previous line', () => {
    const button = deleteButtonOf('сахар');
    button.focus();

    click(button);

    expect(document.activeElement).toBe(rowOf('хлеб').querySelector('.purchase-check'));
  });

  it('after deleting the only product the focus goes to the field', () => {
    app.stop();
    stored = null;
    app = startApp();
    type('огурцы - 1 кг');
    const button = deleteButtonOf('огурцы');
    button.focus();

    click(button);

    expect(document.activeElement).toBe(input);
    expect(app.items()).toEqual([]);
  });

  it('a unit typed in the row rewrites the line and the storage, without redrawing the list', () => {
    const before = rows();

    fieldEvent('хлеб', 'purchase-unit', 'шт');

    expect(input.value).toBe('огурцы - 1 кг\nмолоко - 2 л\nхлеб - 1 шт\nсахар - 0,5 кг');
    expect(savedRows()[2]).toEqual(['хлеб', 1, 'шт', false]);
    // Строки — те же элементы: список не перерисовывался.
    expect(rows()).toEqual(before);
    expect((rowOf('хлеб').querySelector('.purchase-unit') as HTMLInputElement | null)?.value).toBe('шт');
    expect(undoLabels()).toEqual([]);
  });

  it('emptying the unit field leaves the line without units', () => {
    fieldEvent('молоко', 'purchase-unit', '');

    expect(input.value).toBe('огурцы - 1 кг\nмолоко - 2\nхлеб - 1 батон\nсахар - 0,5 кг');
    expect(savedRows()[1]).toEqual(['молоко', 2, '', false]);
  });

  it('a double-click on the name opens the edit field; Enter saves the new name', () => {
    doubleClick(rowOf('сахар').querySelector('.purchase-name') ?? list);
    const field = rowOf('сахар').querySelector<HTMLInputElement>('.purchase-rename');
    if (field === null) {
      throw new Error('поле правки не открылось');
    }
    expect(field.value).toBe('сахар');
    field.value = '  сахар-песок  ';

    key(field, 'Enter');

    // Дробное количество записывается числом — с точкой, как и при правке количества.
    expect(input.value).toBe('огурцы - 1 кг\nмолоко - 2 л\nхлеб - 1 батон\nсахар-песок - 0.5 кг');
    expect(savedRows()[3]).toEqual(['сахар-песок', 0.5, 'кг', false]);
    expect(list.querySelector('.purchase-rename')).toBeNull();
    expect(undoLabels()).toEqual([]);
  });

  it('Escape in the edit field cancels the renaming', () => {
    doubleClick(rowOf('огурцы').querySelector('.purchase-name') ?? list);
    const field = rowOf('огурцы').querySelector<HTMLInputElement>('.purchase-rename');
    if (field === null) {
      throw new Error('поле правки не открылось');
    }
    field.value = 'Не сохранится';

    key(field, 'Escape');

    expect(input.value).toBe(TEXT);
    expect(list.querySelector('.purchase-rename')).toBeNull();
  });

  it('while renaming, a click inside the row does not toggle the checkbox', () => {
    doubleClick(rowOf('огурцы').querySelector('.purchase-name') ?? list);
    const field = rowOf('огурцы').querySelector<HTMLInputElement>('.purchase-rename');
    if (field === null) {
      throw new Error('поле правки не открылось');
    }

    click(field);

    expect(app.items()[0]?.check).toBe(false);
    expect(list.querySelector('.purchase-rename')).not.toBeNull();
  });

  it('«Очистить купленное» is disabled until something is checked', () => {
    expect(clearCheckedButton.disabled).toBe(true);

    list.querySelector<HTMLInputElement>('.purchase-check')?.click();
    expect(clearCheckedButton.disabled).toBe(false);
  });

  it('«Очистить купленное» removes the checked lines from the field and the storage; undo returns them', () => {
    const sugar = rowOf('сахар').querySelector<HTMLInputElement>('.purchase-check');
    const cucumbers = rowOf('огурцы').querySelector<HTMLInputElement>('.purchase-check');
    if (sugar === null || cucumbers === null) {
      throw new Error('флажки не отрисованы');
    }
    sugar.click();
    cucumbers.click();

    clearCheckedButton.click();

    expect(input.value).toBe('молоко - 2 л\nхлеб - 1 батон');
    expect(savedRows().map((row) => row[0])).toEqual(['молоко', 'хлеб']);
    expect(undoLabels()).toEqual(['Купленные продукты убраны']);
    expect(clearCheckedButton.disabled).toBe(true);

    toastShow.mock.calls.at(-1)?.[0].onAction?.();

    expect(input.value).toBe(TEXT);
    expect(savedRows().map((row) => [row[0], row[3]])).toEqual([['огурцы', true], ['молоко', false], ['хлеб', false], ['сахар', true]]);
    expect(clearCheckedButton.disabled).toBe(false);
  });

  it('«Очистить купленное» does nothing when nothing is checked', () => {
    clearCheckedButton.disabled = false;
    clearCheckedButton.click();

    expect(input.value).toBe(TEXT);
    expect(undoLabels()).toEqual([]);
  });
});
