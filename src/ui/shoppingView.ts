import type { ShoppingEntry, ShoppingIssue } from '../domain/shopping';
import { formatCount, groupShopping } from '../domain/shopping';
import { renderIssueList } from './issueList';

/** Элементы DOM для представления списка покупок. */
export interface ShoppingViewElements {
  list: HTMLElement;
  /** Блок проблемных строк; в разметке имеет role="status". */
  issues: HTMLElement;
  storageWarning: HTMLElement;
}

/** Представление списка покупок. */
export interface ShoppingView {
  /**
   * Полностью обновляет список и блок проблемных строк.
   * Строки идут в порядке продуктов в массиве; продукты с общим началом названия
   * показываются подгруппой на месте первого из них.
   */
  render(items: readonly ShoppingEntry[], issues: readonly ShoppingIssue[]): void;
  /**
   * Продукт, которому принадлежит нажатый элемент строки — метка флажка, флажок, название,
   * поле количества или поля строки, — или null, если клик мимо строк (в том числе по заголовку подгруппы).
   * Возвращается тот же объект, что был передан в render.
   */
  itemFor(target: EventTarget | null): ShoppingEntry | null;
  /** Переводит фокус на флажок продукта — после его перестановки в списке. */
  focusCheck(item: ShoppingEntry): void;
  /** Показывает или прячет предупреждение, что покупки не сохраняются. */
  setStorageWarning(visible: boolean): void;
}

/** Элементы одной строки списка. */
interface ItemNodes {
  readonly li: HTMLLIElement;
  /** Метка флажка: флажок и название; клик по названию переключает флажок. */
  readonly toggle: HTMLLabelElement;
  readonly checkbox: HTMLInputElement;
  readonly name: HTMLElement;
  readonly count: HTMLInputElement;
  readonly unit: HTMLElement;
}

/** Оставляет только существующие строки: у продукта, которого больше нет в списке, строки нет. */
function hasRow(li: HTMLLIElement | undefined): li is HTMLLIElement {
  return li !== undefined;
}

/** Создаёт представление списка покупок из элементов DOM. */
export function createShoppingView(elements: ShoppingViewElements): ShoppingView {
  const { list, issues, storageWarning } = elements;
  const doc = list.ownerDocument;
  const seen = new Map<string, ItemNodes>();
  let rendered: readonly ShoppingEntry[] = [];
  let ordered: HTMLLIElement[] = [];

  function build(): ItemNodes {
    const li = doc.createElement('li');
    li.className = 'purchase';

    // Флажок и название — одна метка: браузер сам переключает флажок при клике по названию,
    // а метка занимает всю высоту строки, чтобы не целиться в квадратик флажка.
    const toggle = doc.createElement('label');
    toggle.className = 'purchase-toggle';

    const checkbox = doc.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'purchase-check';

    const name = doc.createElement('span');
    name.className = 'purchase-name';

    const count = doc.createElement('input');
    count.type = 'number';
    count.className = 'purchase-count';
    count.setAttribute('inputmode', 'decimal');
    count.step = 'any';
    count.min = '0';

    const unit = doc.createElement('span');
    unit.className = 'purchase-unit';

    toggle.append(checkbox, name);
    li.append(toggle, count, unit);
    return { li, toggle, checkbox, name, count, unit };
  }

  /** Подгруппа: заголовок с общим началом названий и вложенный список строк её продуктов. */
  function buildGroup(title: string, rows: readonly HTMLLIElement[]): HTMLLIElement {
    const group = doc.createElement('li');
    group.className = 'purchase-group';

    const heading = doc.createElement('span');
    heading.className = 'purchase-group-title';
    heading.textContent = title;

    const nested = doc.createElement('ul');
    nested.className = 'purchase-group-list';
    nested.append(...rows);

    group.append(heading, nested);
    return group;
  }

  function apply(nodes: ItemNodes, item: ShoppingEntry): void {
    nodes.li.classList.toggle('done', item.check);
    nodes.checkbox.checked = item.check;
    nodes.checkbox.setAttribute('aria-label', `Куплено: ${item.name}`);
    nodes.name.textContent = item.name;
    nodes.count.value = formatCount(item.count);
    nodes.count.setAttribute('aria-label', `Количество: ${item.name}`);
    nodes.unit.textContent = item.unit;
    // Без единиц («яйца - 10») элемент скрыт, чтобы не оставлять лишнего отступа.
    nodes.unit.hidden = item.unit === '';
  }

  function render(items: readonly ShoppingEntry[], issuesList: readonly ShoppingIssue[]): void {
    const keep = new Set(items.map((item) => item.id));
    const rows = new Map<string, HTMLLIElement>();

    for (const item of items) {
      let nodes = seen.get(item.id);
      if (nodes === undefined) {
        nodes = build();
        seen.set(item.id, nodes);
      }
      apply(nodes, item);
      rows.set(item.id, nodes.li);
    }

    for (const [id, nodes] of seen) {
      if (!keep.has(id)) {
        nodes.li.remove();
        seen.delete(id);
      }
    }

    // Верхний уровень списка: одиночные строки и подгруппы — в порядке показа.
    const top: HTMLLIElement[] = [];
    for (const part of groupShopping(items)) {
      const partRows = part.items.map((item) => rows.get(item.id)).filter(hasRow);
      const only = partRows[0];
      top.push(part.items.length === 1 && only !== undefined ? only : buildGroup(part.title, partRows));
    }

    // Прежние обёртки подгрупп больше не нужны: список верхнего уровня собирается заново,
    // строки продуктов переиспользуются.
    list.replaceChildren(...top);
    rendered = items;
    ordered = items.map((item) => rows.get(item.id)).filter(hasRow);

    renderIssueList(issues, issuesList);
  }

  return {
    render,
    itemFor(target) {
      if (!(target instanceof Element)) {
        return null;
      }
      const row = target.closest('.purchase');
      if (row === null || !list.contains(row)) {
        return null;
      }
      const index = ordered.findIndex((li) => li === row);
      return rendered[index] ?? null;
    },
    focusCheck(item) {
      seen.get(item.id)?.checkbox.focus();
    },
    setStorageWarning(visible) {
      storageWarning.hidden = !visible;
    },
  };
}
