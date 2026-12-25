import type { ShoppingCategoryId } from '../domain/shoppingCategories';
import type { ShoppingEntry, ShoppingIssue, ShoppingSection } from '../domain/shopping';
import { formatCount, sectionShopping } from '../domain/shopping';
import { renderIssueList } from './issueList';

/** Текст кнопки, когда в списке есть неотмеченные продукты. */
const SELECT_ALL_LABEL = 'Выделить все';
/** Текст кнопки, когда отмечены все продукты списка. */
const UNSELECT_ALL_LABEL = 'Снять выделение';
/** Значок у заголовка группы: свёрнутая и развёрнутая. */
const COLLAPSED_MARK = '▸';
const EXPANDED_MARK = '▾';

/** Вид сообщения о копировании списка: info — список записан в буфер обмена, warning — не записан. */
export type ShoppingNoticeKind = 'info' | 'warning';

/** Сообщение о результате копирования списка покупок. */
export interface ShoppingNotice {
  readonly kind: ShoppingNoticeKind;
  readonly text: string;
}

/** Элементы DOM для представления списка покупок. */
export interface ShoppingViewElements {
  list: HTMLElement;
  /** Кнопка «Выделить все» / «Снять выделение»: доступна, только когда список не пуст. */
  selectAllButton: HTMLButtonElement;
  /** Кнопка «Скопировать некупленное»: доступна, только когда есть неотмеченные продукты. */
  copyButton: HTMLButtonElement;
  /** Блок сообщения о копировании; в разметке имеет role="status". */
  copyNotice: HTMLElement;
  /** Блок проблемных строк; в разметке имеет role="status". */
  issues: HTMLElement;
  storageWarning: HTMLElement;
}

/** Представление списка покупок. */
export interface ShoppingView {
  /**
   * Полноcтью обновляет список и блок проблемных строк.
   * Продукты распределяются по группам — «Овощи», «Фрукты», «Хлебобулочные», «Мясное», «Каши и крупы», «Прочее» —
   * в порядке групп, внутри группы — в порядке массива; продукты с общим началом названия
   * показываются подгруппой на месте первого из них. Свёрнутые группы остаются свёрнутыми.
   * Кнопка «Выделить все» доступна, только когда список не пуст; когда отмечены все продукты,
   * она называется «Снять выделение». Кнопка «Скопировать некупленное» доступна, только когда
   * есть неотмеченные продукты — в том числе в свёрнутых группах.
   */
  render(items: readonly ShoppingEntry[], issues: readonly ShoppingIssue[]): void;
  /**
   * Продукт, которому принадлежит нажатый элемент строки — метка флажка, флажок, название,
   * поле количества или поля строки, — или null, если клик мимо строк (в том числе по заголовку
   * группы или подгруппы).
   * Возвращается тот же объект, что был передан в render.
   */
  itemFor(target: EventTarget | null): ShoppingEntry | null;
  /** Переводит фокус на флажок продукта — после его перестановки в списке. */
  focusCheck(item: ShoppingEntry): void;
  /** Показывает или прячет предупреждение, что покупки не сохраняются. */
  setStorageWarning(visible: boolean): void;
  /** Показывает сообщение о копировании списка — успех или неудачу; null прячет блок. */
  setCopyNotice(notice: ShoppingNotice | null): void;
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

/** Элементы группы одной категории: кнопка-заголовок со счётчиком и вложенный список частей группы. */
interface SectionNodes {
  readonly li: HTMLLIElement;
  /** Кнопка-заголовок: клик сворачивает или разворачивает группу. */
  readonly toggle: HTMLButtonElement;
  readonly marker: HTMLElement;
  readonly title: HTMLElement;
  readonly count: HTMLElement;
  readonly list: HTMLUListElement;
}

/** Создаёт представление списка покупок из элементов DOM. */
export function createShoppingView(elements: ShoppingViewElements): ShoppingView {
  const { list, issues, storageWarning, selectAllButton, copyButton, copyNotice } = elements;
  const doc = list.ownerDocument;
  const seen = new Map<string, ItemNodes>();
  const sectionsSeen = new Map<ShoppingCategoryId, SectionNodes>();
  /** Свёрнутые группы: состояние живёт в представлении и переживает перерисовки. */
  const collapsed = new Set<ShoppingCategoryId>();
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

  /** Показывает или прячет продукты группы по её состоянию — свёрнута или развёрнута. */
  function applyCollapsed(id: ShoppingCategoryId): void {
    const nodes = sectionsSeen.get(id);
    if (nodes === undefined) {
      return;
    }
    const isCollapsed = collapsed.has(id);
    nodes.list.hidden = isCollapsed;
    nodes.toggle.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
    nodes.marker.textContent = isCollapsed ? COLLAPSED_MARK : EXPANDED_MARK;
  }

  /** Группа одной категории: кнопка-заголовок (значок, название, счётчик продуктов) и список частей. */
  function buildSection(section: ShoppingSection): SectionNodes {
    const id = section.id;
    const li = doc.createElement('li');
    li.className = 'purchase-section';
    li.setAttribute('data-category', id);

    const toggle = doc.createElement('button');
    toggle.type = 'button';
    toggle.className = 'purchase-section-toggle';

    const marker = doc.createElement('span');
    marker.className = 'purchase-section-marker';
    marker.setAttribute('aria-hidden', 'true');

    const title = doc.createElement('span');
    title.className = 'purchase-section-title';
    title.textContent = section.title;

    const count = doc.createElement('span');
    count.className = 'purchase-section-count';

    const nested = doc.createElement('ul');
    nested.className = 'purchase-section-list';
    nested.id = `shopping-section-${id}`;
    toggle.setAttribute('aria-controls', nested.id);

    const nodes: SectionNodes = { li, toggle, marker, title, count, list: nested };
    // Сворачивание — чистое состояние показа: клик по заголовку прячет или показывает продукты
    // группы, не трогая список и хранилище. Повторный клик двойного щелчка не сворачивает обратно.
    toggle.addEventListener('click', (event) => {
      if (event instanceof UIEvent && event.detail > 1) {
        return;
      }
      if (collapsed.has(id)) {
        collapsed.delete(id);
      }
      else {
        collapsed.add(id);
      }
      applyCollapsed(id);
    });

    toggle.append(marker, title, count);
    li.append(toggle, nested);
    return nodes;
  }

  /** Кнопка «Выделить все»: недоступна без продуктов; «Снять выделение», когда отмечены все. */
  function applySelectAll(items: readonly ShoppingEntry[]): void {
    selectAllButton.disabled = items.length === 0;
    selectAllButton.textContent =
      items.length > 0 && items.every((item) => item.check) ? UNSELECT_ALL_LABEL : SELECT_ALL_LABEL;
  }

  /** Кнопка «Скопировать некупленное»: недоступна, когда неотмеченных продуктов нет — список пуст или всё куплено. */
  function applyCopyButton(items: readonly ShoppingEntry[]): void {
    copyButton.disabled = !items.some((item) => !item.check);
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

    // Верхний уровень списка — группы по категориям, внутри — одиночные строки и подгруппы
    // в порядке показа. Обёртки групп переиспользуются (в них живёт состояние сворачивания),
    // обёртки подгрупп собираются заново, строки продуктов переиспользуются.
    const sections = sectionShopping(items);
    const top: HTMLLIElement[] = [];
    const shownItems: ShoppingEntry[] = [];
    const shownRows: HTMLLIElement[] = [];
    for (const section of sections) {
      let nodes = sectionsSeen.get(section.id);
      if (nodes === undefined) {
        nodes = buildSection(section);
        sectionsSeen.set(section.id, nodes);
      }
      nodes.count.textContent = String(section.parts.reduce((sum, part) => sum + part.items.length, 0));

      const sectionTop: HTMLLIElement[] = [];
      for (const part of section.parts) {
        const partRows: HTMLLIElement[] = [];
        for (const item of part.items) {
          const row = rows.get(item.id);
          if (row !== undefined) {
            partRows.push(row);
            shownItems.push(item);
          }
        }
        const only = partRows[0];
        sectionTop.push(part.items.length === 1 && only !== undefined ? only : buildGroup(part.title, partRows));
        shownRows.push(...partRows);
      }
      nodes.list.replaceChildren(...sectionTop);
      applyCollapsed(section.id);
      top.push(nodes.li);
    }

    for (const [id, nodes] of sectionsSeen) {
      if (!sections.some((section) => section.id === id)) {
        nodes.li.remove();
        sectionsSeen.delete(id);
        // Группа, оставшаяся без продуктов, забывает свёрнутость: вернувшись, она развёрнута.
        collapsed.delete(id);
      }
    }

    list.replaceChildren(...top);
    rendered = shownItems;
    ordered = shownRows;
    applySelectAll(items);
    applyCopyButton(items);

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
    setCopyNotice(notice) {
      if (notice === null) {
        copyNotice.hidden = true;
        copyNotice.textContent = '';
        return;
      }
      copyNotice.textContent = notice.text;
      copyNotice.className = `notice notice-${notice.kind} shopping-copy-notice`;
      copyNotice.hidden = false;
    },
  };
}
