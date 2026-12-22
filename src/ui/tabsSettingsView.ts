/**
 * Окно «Настроить вкладки»: <dialog> со списком вкладок и галочкой у каждой.
 * Снятая галочка — вкладка скрыта в переключателе. Последнюю видимую вкладку скрыть нельзя:
 * её галочка заблокирована.
 *
 * Представление только показывает и сообщает о действиях пользователя; скрывает вкладки
 * и хранит их состояние приложение (app/createTabsSettingsApp.ts).
 * DOM строится только через createElement и textContent.
 */

/** Одна строка окна: вкладка, её название и состояние галочки. */
export interface TabSetting {
  readonly id: string;
  readonly title: string;
  /** Вкладка скрыта: галочка снята. */
  readonly hidden: boolean;
  /** Единственная видимая вкладка: галочку снять нельзя. */
  readonly locked: boolean;
}

/** Элементы окна — из разметки страницы; прочие находятся по id внутри них. */
export interface TabsSettingsElements {
  /** Окно: <dialog> со списком вкладок и кнопкой закрытия. */
  readonly dialog: HTMLDialogElement;
}

/** Представление окна настройки вкладок. */
export interface TabsSettingsView {
  /** Показывает вкладки в порядке списка; строки окна переиспользуются, открытое окно обновляется. */
  render(settings: readonly TabSetting[]): void;
  /** Открывает окно и переводит фокус на первую галочку, которую можно изменить. */
  open(): void;
  close(): void;
  isOpen(): boolean;
  /** Пользователь поставил или снял галочку вкладки; возвращает функцию отписки. */
  onToggle(listener: (id: string) => void): () => void;
}

/** Строка окна; она переживает перерисовки, чтобы галочка не теряла фокус. */
interface SettingRow {
  readonly item: HTMLLIElement;
  readonly input: HTMLInputElement;
  readonly title: HTMLSpanElement;
}

/** Находит элемент внутри root; ошибка — если разметка страницы не согласована с представлением. */
function required<T extends Element>(root: ParentNode, selector: string, constructor: { new (): T }): T {
  const element = root.querySelector(selector);
  if (!(element instanceof constructor)) {
    throw new Error(`Не найден элемент ${selector}`);
  }
  return element;
}

/** Создаёт представление окна настройки вкладок из элементов страницы. */
export function createTabsSettingsView(elements: TabsSettingsElements): TabsSettingsView {
  const { dialog } = elements;
  const list = required(dialog, '#tabs-settings', HTMLElement);
  const closeButton = required(dialog, '#tabs-close', HTMLButtonElement);

  const rows = new Map<string, SettingRow>();
  const toggleListeners = new Set<(id: string) => void>();
  let settings: readonly TabSetting[] = [];

  /** Строит строку вкладки: метка с галочкой и названием — галочку ставит и клик по названию. */
  function createRow(id: string): SettingRow {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'tabs-setting-check';
    input.addEventListener('change', () => {
      for (const listener of toggleListeners) {
        listener(id);
      }
    });
    const title = document.createElement('span');
    title.className = 'tabs-setting-title';
    const label = document.createElement('label');
    label.className = 'tabs-setting-label';
    label.append(input, title);
    const item = document.createElement('li');
    item.className = 'tabs-setting';
    item.append(label);
    list.append(item);
    const row: SettingRow = { item, input, title };
    rows.set(id, row);
    return row;
  }

  function render(next: readonly TabSetting[]): void {
    settings = next;
    const ids = new Set(next.map((setting) => setting.id));
    // Вкладок, которых больше нет в списке, в окне тоже нет.
    for (const [id, row] of rows) {
      if (!ids.has(id)) {
        row.item.remove();
        rows.delete(id);
      }
    }
    for (const setting of next) {
      // Строка обновляется на месте: заменённая галочка потеряла бы фокус.
      const row = rows.get(setting.id) ?? createRow(setting.id);
      row.input.checked = !setting.hidden;
      row.input.disabled = setting.locked;
      row.title.textContent = setting.title;
      row.item.classList.toggle('tabs-setting-locked', setting.locked);
    }
  }

  /** Куда переходит фокус при открытии: первая галочка, которую можно изменить, иначе кнопка закрытия. */
  function focusFirst(): void {
    const changeable = settings.find((setting) => !setting.locked);
    const input = changeable === undefined ? undefined : rows.get(changeable.id)?.input;
    (input ?? closeButton).focus();
  }

  function close(): void {
    if (!dialog.open) {
      return;
    }
    if (typeof dialog.close === 'function') {
      dialog.close();
    } else {
      // Браузер без метода close: окно открыто атрибутом open.
      dialog.removeAttribute('open');
    }
  }

  closeButton.addEventListener('click', () => {
    close();
  });
  // Клик по фону закрывает окно: его ловит сам dialog, содержимое закрывает внутренний блок.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) {
      close();
    }
  });

  return {
    render,
    open() {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          dialog.showModal();
        } else {
          dialog.setAttribute('open', '');
        }
      }
      focusFirst();
    },
    close,
    isOpen: () => dialog.open,
    onToggle(listener) {
      toggleListeners.add(listener);
      return () => {
        toggleListeners.delete(listener);
      };
    },
  };
}
