import type { ShoppingCategoryId } from '../domain/shoppingCategories';
import type { ShoppingEntry, ShoppingIssue, ShoppingSection } from '../domain/shopping';
import { formatCount, sectionShopping } from '../domain/shopping';
import { createIcon, type IconName } from './icons';
import { renderIssueList } from './issueList';

/** Текст кнопки, когда в списке есть неотмеченные продукты. */
const SELECT_ALL_LABEL = 'Выделить все';
/** Текст кнопки, когда отмечены все продукты списка. */
const UNSELECT_ALL_LABEL = 'Снять выделение';

/**
 * Иконка кнопки «Выделить все» — мастер-флажок: пустой квадрат, пока есть неотмеченные продукты,
 * и квадрат с галочкой, когда отмечены все. Имя кнопки — доступное имя и подсказка.
 */
export const SELECT_ALL_ICONS = { select: 'square', unselect: 'square-check' } as const;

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
  /**
   * Кнопка «Выделить все» / «Снять выделение» — иконка без текста: доступна, только когда список
   * не пуст; имя и подсказку ставит представление, иконку — по состоянию (`SELECT_ALL_ICONS`).
   */
  selectAllButton: HTMLButtonElement;
  /** Кнопка «Скопировать некупленное»: доступна, только когда есть неотмеченные продукты. */
  copyButton: HTMLButtonElement;
  /** Блок сообщения о копировании; в разметке имеет role="status". */
  copyNotice: HTMLElement;
  /** Блок проблемных строк; в разметке имеет role="status". */
  issues: HTMLElement;
  storageWarning: HTMLElement;
  /**
   * Сообщение пустого списка («Список пуст») — сосед списка, не его ребёнок:
   * показывается, когда продуктов нет. Без него список просто пуст.
   */
  emptyState?: HTMLElement;
  /**
   * Кнопка «Очистить купленное»: убирает отмеченные продукты; доступна, только когда
   * есть отмеченные. Без неё кнопки нет — как в прежней разметке.
   */
  clearCheckedButton?: HTMLButtonElement;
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
  /**
   * Нажата ли кнопка «Удалить» строки продукта (в том числе её значок) — true, если да.
   */
  isDeleteAction(target: EventTarget | null): boolean;
  /** Цель события — название продукта (по двойному щелчку открывается правка). */
  isName(target: EventTarget | null): boolean;
  /** Идёт ли правка названия: клики по метке флажок тогда не переключают. */
  isRenaming(): boolean;
  /** Открывает правку названия продукта: вместо названия — поле с текущим текстом, фокус в нём. */
  beginRename(item: ShoppingEntry): void;
  /**
   * Подписывает на сохранение названия: Enter и потеря фокуса полем правки сообщают
   * новый текст, если он не пуст и изменился.
   */
  onRename(listener: (item: ShoppingEntry, name: string) => void): void;
}

/** Элементы одной строки списка. */
interface ItemNodes {
  readonly li: HTMLLIElement;
  /** Метка флажка: флажок и название; клик по названию переключает флажок. */
  readonly toggle: HTMLLabelElement;
  readonly checkbox: HTMLInputElement;
  readonly name: HTMLSpanElement;
  readonly count: HTMLInputElement;
  readonly unit: HTMLInputElement;
  readonly deleteButton: HTMLButtonElement;
  /** Поле правки названия: есть, только пока продукт переименовывается. */
  nameInput: HTMLInputElement | null;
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
  const { list, issues, storageWarning, selectAllButton, copyButton, copyNotice, emptyState, clearCheckedButton } = elements;
  const doc = list.ownerDocument;
  const seen = new Map<string, ItemNodes>();
  const sectionsSeen = new Map<ShoppingCategoryId, SectionNodes>();
  /** Свёрнутые группы: состояние живёт в представлении и переживает перерисовки. */
  const collapsed = new Set<ShoppingCategoryId>();
  let rendered: readonly ShoppingEntry[] = [];
  let ordered: HTMLLIElement[] = [];
  /** Продукт, название которого правится; null — правки нет. */
  let renaming: ShoppingEntry | null = null;
  let renameListener: ((item: ShoppingEntry, name: string) => void) | null = null;

  /** Имя иконки кнопки «Выделить все» с последней отрисовки; null — иконки ещё нет. */
  let selectAllIcon: IconName | null = null;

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

    // Единицы — поле: их можно править в строке; без единиц поле пустое с подсказкой «ед.».
    const unit = doc.createElement('input');
    unit.type = 'text';
    unit.className = 'purchase-unit';
    unit.placeholder = 'ед.';
    unit.setAttribute('autocomplete', 'off');
    unit.setAttribute('spellcheck', 'false');

    // «Удалить» — кнопка-иконка вне метки: клик по ней продукт не отмечает.
    const deleteButton = doc.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'purchase-delete';
    deleteButton.setAttribute('aria-label', 'Удалить');
    deleteButton.title = 'Удалить';
    deleteButton.replaceChildren(createIcon(doc, 'trash'));

    toggle.append(checkbox, name);
    li.append(toggle, count, unit, deleteButton);
    return { li, toggle, checkbox, name, count, unit, deleteButton, nameInput: null };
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

  /** Показывает или прячет продукты группы по её состоянию — свёрнута или развёрнута. Значок-стрелка разворачивается CSS по aria-expanded. */
  function applyCollapsed(id: ShoppingCategoryId): void {
    const nodes = sectionsSeen.get(id);
    if (nodes === undefined) {
      return;
    }
    const isCollapsed = collapsed.has(id);
    nodes.list.hidden = isCollapsed;
    nodes.toggle.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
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

    // Значок-стрелка: развёрнутая группа — вниз, свёрнутая — повёрнута (CSS по aria-expanded).
    const marker = doc.createElement('span');
    marker.className = 'purchase-section-marker';
    marker.setAttribute('aria-hidden', 'true');
    marker.replaceChildren(createIcon(doc, 'chevron-down'));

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
    const allChecked = items.length > 0 && items.every((item) => item.check);
    // Иконка меняется только со сменой состояния: перерисовка списка её не перестраивает.
    const icon: IconName = allChecked ? SELECT_ALL_ICONS.unselect : SELECT_ALL_ICONS.select;
    if (icon !== selectAllIcon) {
      selectAllIcon = icon;
      selectAllButton.replaceChildren(createIcon(doc, icon));
    }
    selectAllButton.setAttribute('aria-label', allChecked ? UNSELECT_ALL_LABEL : SELECT_ALL_LABEL);
    selectAllButton.title = allChecked ? UNSELECT_ALL_LABEL : SELECT_ALL_LABEL;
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
    nodes.unit.value = item.unit;
    nodes.unit.setAttribute('aria-label', `Единицы: ${item.name}`);
    nodes.deleteButton.setAttribute('aria-label', `Удалить: ${item.name}`);
    nodes.deleteButton.title = `Удалить: ${item.name}`;
  }

  /** Закрывает правку названия: поле заменяется названием. */
  function endRename(): void {
    if (renaming === null) {
      return;
    }
    const item = renaming;
    const nodes = seen.get(item.id);
    renaming = null;
    if (nodes === undefined || nodes.nameInput === null) {
      return;
    }
    nodes.nameInput.replaceWith(nodes.name);
    nodes.nameInput = null;
    nodes.name.textContent = item.name;
  }

  /**
   * Завершает правку: сообщает новое название, если оно не пусто и изменилось.
   * После Enter фокус — на флажке того же продукта: строка мог уехать на другое место
   * (алфавит), но идентификатор продукта — номер строки — при переименовании не меняется.
   */
  function commitRename(item: ShoppingEntry, focusCheck: boolean): void {
    const id = item.id;
    const nodes = seen.get(id);
    const name = nodes?.nameInput?.value.trim() ?? '';
    endRename();
    if (name !== '' && name !== item.name && renameListener !== null) {
      renameListener(item, name);
    }
    if (focusCheck) {
      seen.get(id)?.checkbox.focus();
    }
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
        if (renaming !== null && renaming.id === id) {
          endRename();
        }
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
    if (clearCheckedButton !== undefined) {
      clearCheckedButton.disabled = !items.some((item) => item.check);
    }
    if (emptyState !== undefined) {
      emptyState.hidden = items.length > 0;
    }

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

    isDeleteAction(target) {
      return target instanceof Element && target.closest('.purchase-delete') !== null && list.contains(target);
    },

    isName(target) {
      return target instanceof Element && target.closest('.purchase-name') !== null && list.contains(target);
    },

    isRenaming() {
      return renaming !== null;
    },

    beginRename(item) {
      const nodes = seen.get(item.id);
      if (nodes === undefined) {
        return;
      }
      if (renaming !== null) {
        commitRename(renaming, false);
      }
      renaming = item;
      const input = doc.createElement('input');
      input.type = 'text';
      input.className = 'purchase-rename';
      input.value = item.name;
      input.setAttribute('aria-label', 'Название продукта');
      input.setAttribute('autocomplete', 'off');
      nodes.name.replaceWith(input);
      nodes.nameInput = input;

      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.isComposing) {
          event.preventDefault();
          commitRename(item, true);
        }
        else if (event.key === 'Escape') {
          event.preventDefault();
          endRename();
          seen.get(item.id)?.checkbox.focus();
        }
      });
      input.addEventListener('blur', () => {
        if (renaming === item) {
          commitRename(item, false);
        }
      });

      input.focus();
      input.select();
    },

    onRename(listener) {
      renameListener = listener;
    },
  };
}
