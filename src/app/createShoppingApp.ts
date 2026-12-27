import type { ShoppingEntry, ShoppingIssue } from '../domain/shopping';
import {
  keepShoppingChecks,
  parseShopping,
  parseStoredShopping,
  removeShoppingLine,
  replaceShoppingLine,
  serializeShopping,
  setAllShoppingChecks,
  shoppingText,
  sortShopping,
  uncheckedShoppingText,
  updateShoppingItem,
} from '../domain/shopping';
import type { ClipboardWriter } from '../services/clipboard';
import type { ShoppingStorage } from '../services/storage';
import type { ShoppingView } from '../ui/shoppingView';
import type { Undo } from './createUndo';
import { isToggleClick } from './toggleClick';

/** Сообщения о копировании списка покупок в буфер обмена. */
export const COPY_MESSAGES = {
  /** Некупленные продукты записаны в буфер обмена. */
  copied: 'Некупленные продукты скопированы в буфер обмена',
  /** Браузер не дал записать в буфер обмена или страница открыта без защиты — не по HTTPS. */
  failed: 'Список не скопирован: нет доступа к буферу обмена',
} as const;

/** Зависимости для создания приложения списка покупок. */
export interface ShoppingAppDependencies {
  /** Поле с текстом списка: по строке «название - количество» на продукт. */
  readonly input: HTMLTextAreaElement;
  /**
   * Список продуктов; клики по строкам — обрабатываются делегированием:
   * флажок «куплено» переключается и кликом по названию (метка `.purchase-toggle`).
   */
  readonly list: HTMLElement;
  /**
   * Кнопка «Выделить все» / «Снять выделение»: клик отмечает все продукты, а когда отмечены все, —
   * снимает отметку со всех.
   */
  readonly selectAllButton: HTMLButtonElement;
  /**
   * Кнопка «Скопировать некупленное»: клик записывает в буфер обмена текст неотмеченных продуктов.
   */
  readonly copyButton: HTMLButtonElement;
  /**
   * Кнопка «Очистить купленное»: убирает из списка отмеченные продукты; доступна, только
   * когда есть отмеченные. Без неё очистки нет — как в прежней разметке.
   */
  readonly clearCheckedButton?: HTMLButtonElement;
  readonly storage: ShoppingStorage;
  /** Буфер обмена: в него записывается список некупленных продуктов. */
  readonly clipboard: ClipboardWriter;
  readonly view: ShoppingView;
  /** Отмена последнего разрушающего действия; без неё удаление не отменяется. */
  readonly undo?: Undo;
}

/** Тексты тоста отмены для действий над всем списком. */
export const UNDO_LABELS = {
  /** «Выделить все»: отмечены все продукты. */
  allChecked: 'Все продукты отмечены',
  /** «Снять выделение»: сняты все отметки. */
  allUnchecked: 'Все отметки сняты',
  /** «Очистить купленное». */
  checkedCleared: 'Купленные продукты убраны',
} as const;

/** Текст тоста отмены после удаления одного продукта. */
export function deletedProductLabel(name: string): string {
  return `Продукт удалён: ${name}`;
}

/** Снимок списка для отмены: продукты, проблемные строки и текст поля — всё, что меняет действие. */
interface ShoppingSnapshot {
  readonly items: readonly ShoppingEntry[];
  readonly issues: readonly ShoppingIssue[];
  readonly text: string;
}

/** Приложение списка покупок. */
export interface ShoppingApp {
  start(): void;
  stop(): void;
  /**
   * Вызывается при открытии вкладки: перечитывает хранилище и обновляет поле и список,
   * если список в нём менялся вне этого приложения (например, загружен из файла).
   */
  refresh(): void;
  /** Текущий список в порядке строк поля — в том же порядке, что и в хранилище. */
  items(): readonly ShoppingEntry[];
}

/** Создаёт приложение списка покупок. */
export function createShoppingApp(deps: ShoppingAppDependencies): ShoppingApp {
  let started = false;
  /** Номер запуска: восстановление после отмены не возвращает прежний список, если с тех пор приложение перезапускалось (например, загрузили конфигурацию). */
  let epoch = 0;
  let items: readonly ShoppingEntry[] = [];
  let issues: readonly ShoppingIssue[] = [];
  /** Текст последней успешной записи в хранилище. */
  let lastSaved: string | null = null;
  /** false, если последняя запись не удалась: тогда в памяти есть то, чего нет в хранилище. */
  let storageCurrent = true;
  let inputListener: (() => void) | null = null;
  let listListener: ((event: Event) => void) | null = null;
  let selectAllListener: (() => void) | null = null;
  let copyListener: (() => void) | null = null;
  let clearCheckedListener: (() => void) | null = null;
  let dblClickListener: ((event: MouseEvent) => void) | null = null;

  function persist(): void {
    const text = serializeShopping(items);
    const saved = deps.storage.save(text);
    if (saved) {
      lastSaved = text;
    }
    storageCurrent = saved;
    deps.view.setStorageWarning(!saved);
  }

  function render(): void {
    deps.view.render(sortShopping(items), issues);
  }

  /** Заполняет поле и список из хранилища: по строке на продукт, отметки «куплено» сохраняются. */
  function restore(): void {
    const saved = deps.storage.load();
    const stored = saved === null ? null : parseStoredShopping(saved);
    items =
      stored === null
        ? []
        : stored.map((item, index) => ({ ...item, id: `line-${index + 1}`, line: index + 1 }));
    issues = [];
    lastSaved = saved;
    deps.input.value = shoppingText(items);
  }

  /** Текст поля → список: правка любой строки меняет и список, и хранилище. */
  function edit(): void {

    const result = parseShopping(deps.input.value);
    items = keepShoppingChecks(result.entries, items);
    issues = result.issues;
    persist();
    render();
  }

  /**
   * Продукт из текущего списка по строке того, что вернуло представление.
   * Представление знает объекты на момент последней отрисовки, а количество правится без отрисовки.
   */
  function currentAt(entry: ShoppingEntry): ShoppingEntry | null {
    return items.find((item) => item.line === entry.line) ?? null;
  }

  /** Отметка «куплено»: продукт уходит вниз списка; текст поля не меняется. */
  function setCheck(target: ShoppingEntry, check: boolean): void {
    const current = currentAt(target);
    if (current === null) {
      return;
    }
    const active = deps.list.ownerDocument.activeElement;
    const hadFocus = active !== null && deps.list.contains(active);
    const update = updateShoppingItem(items, current, { check });
    if (update === null) {
      return;
    }
    items = update.items;
    persist();
    render();
    if (hadFocus) {
      deps.view.focusCheck(update.item);
    }
  }

  /** Новое количество в строке списка: меняет продукт, его строку в поле и хранилище. */
  function setCount(target: ShoppingEntry, count: number): void {
    const current = currentAt(target);
    if (current === null) {
      return;
    }
    const update = updateShoppingItem(items, current, { count });
    if (update === null) {
      return;
    }
    items = update.items;
    deps.input.value = replaceShoppingLine(deps.input.value, current.line, shoppingText([update.item]));
    persist();
  }

  /** Снимок состояния до разрушающего действия. */
  function snapshot(): ShoppingSnapshot {
    return { items, issues, text: deps.input.value };
  }

  /**
   * Возвращает список, каким он был до разрушающего действия: продукты, проблемные строки
   * и текст поля, — тем же путём, что и действие пользователя: запись в наблюдаемое хранилище
   * и отрисовка. Ничего не делает, если с тех пор приложение перезапускалось или остановлено.
   */
  function restoreSnapshot(previous: ShoppingSnapshot, snapshotEpoch: number): void {
    if (!started || snapshotEpoch !== epoch) {
      return;
    }
    items = previous.items;
    issues = previous.issues;
    deps.input.value = previous.text;
    persist();
    render();
  }

  /** Запоминает разрушенное состояние для отмены, если отмена подключена. */
  function offerUndo(label: string, restore: () => void): void {
    deps.undo?.push({ label, restore });
  }

  /**
   * «Выделить все»: отметка «куплено» у всех продуктов — или снятие отметки со всех.
   * Текст поля не меняется; если менять нечего (в том числе список пуст), ничего не происходит.
   * Действие можно отменить из тоста.
   */
  function setAllChecks(check: boolean): void {
    const next = setAllShoppingChecks(items, check);
    if (next === items) {
      return;
    }
    const previous = snapshot();
    const snapshotEpoch = epoch;
    items = next;
    persist();
    render();
    offerUndo(check ? UNDO_LABELS.allChecked : UNDO_LABELS.allUnchecked, () => restoreSnapshot(previous, snapshotEpoch));
  }

  /** Новый текст поля — тот же путь, что и ввод пользователя: список и хранилище пересобираются из текста. */
  function applyText(text: string): void {
    deps.input.value = text;
    edit();
  }

  /**
   * Удаляет продукт: его строка уходит из текста поля, список пересобирается, как при вводе.
   * Действие можно отменить из тоста. Фокус был в списке — он переходит на флажок продукта,
   * занявшего место удалённого (следующей строки), а если удалили последнюю строку, — предыдущей;
   * когда продуктов не осталось, — в поле списка.
   */
  function remove(target: ShoppingEntry): void {
    const current = currentAt(target);
    if (current === null) {
      return;
    }
    const doc = deps.list.ownerDocument;
    const active = doc.activeElement;
    const hadFocus = active !== null && deps.list.contains(active);
    const previous = snapshot();
    const snapshotEpoch = epoch;
    applyText(removeShoppingLine(deps.input.value, current.line));
    offerUndo(deletedProductLabel(current.name), () => restoreSnapshot(previous, snapshotEpoch));
    if (hadFocus) {
      // Список уже пересобран: на месте удалённой строки — следующая, если она была.
      const neighbor =
        items.find((item) => item.line === current.line) ?? items.find((item) => item.line === current.line - 1);
      if (neighbor === undefined) {
        deps.input.focus();
      }
      else {
        deps.view.focusCheck(neighbor);
      }
    }
  }

  /** Новые единицы в строке списка: меняют продукт, его строку в поле и хранилище. Список не перерисовывается. */
  function setUnit(target: ShoppingEntry, unit: string): void {
    const current = currentAt(target);
    if (current === null) {
      return;
    }
    const update = updateShoppingItem(items, current, { unit });
    if (update === null) {
      return;
    }
    items = update.items;
    deps.input.value = replaceShoppingLine(deps.input.value, current.line, shoppingText([update.item]));
    persist();
  }

  /** Переименование продукта: строка поля переписывается с новым названием, список пересобирается, как при вводе. */
  function rename(target: ShoppingEntry, name: string): void {
    const current = currentAt(target);
    if (current === null) {
      return;
    }
    applyText(replaceShoppingLine(deps.input.value, current.line, shoppingText([{ ...current, name }])));
  }

  /**
   * «Очистить купленное»: убирает из списка продукты с отметкой «куплено»; текст поля —
   * без их строк. Ничего не происходит, когда отмеченных нет. Действие можно отменить из тоста.
   */
  function clearChecked(): void {
    if (!items.some((item) => item.check)) {
      return;
    }
    const previous = snapshot();
    const snapshotEpoch = epoch;
    // Строки убираются снизу вверх, чтобы номера остальных не сдвигались.
    let text = deps.input.value;
    const lines = items.filter((item) => item.check).map((item) => item.line).sort((a, b) => b - a);
    for (const line of lines) {
      text = removeShoppingLine(text, line);
    }
    applyText(text);
    offerUndo(UNDO_LABELS.checkedCleared, () => restoreSnapshot(previous, snapshotEpoch));
  }

  /**
   * «Скопировать некупленное»: текст неотмеченных продуктов — в буфер обмена, по строке
   * «название - количество единицы», в порядке показа. Список, поле и хранилище не меняются.
   * Если копировать нечего (в том числе список пуст), ничего не происходит. Результат записи —
   * сообщение представлению; ответ, пришедший после остановки приложения, не показывается.
   */
  function copyUnchecked(): void {
    const text = uncheckedShoppingText(items);
    if (text === '') {
      return;
    }
    void deps.clipboard.writeText(text).then((result) => {
      if (!started) {
        return;
      }
      deps.view.setCopyNotice(
        result.ok ? { kind: 'info', text: COPY_MESSAGES.copied } : { kind: 'warning', text: COPY_MESSAGES.failed },
      );
    });
  }

  function onListEvent(event: Event): void {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    if (event.type === 'click') {
      // «Удалить» в строке — до всех проверок клика: кнопка действует и после двойного щелчка.
      if (deps.view.isDeleteAction(target)) {
        const hit = deps.view.itemFor(target);
        if (hit !== null) {
          remove(hit);
        }
        return;
      }
      // Флажок с названием — метка: браузер сам переключает флажок и присылает change.
      // Клик, который не должен отмечать продукт (повторный клик двойного щелчка,
      // клик, завершающий выделение текста), отменяет это переключение. То же — пока
      // правится название: клик по полю правки (оно внутри метки) продукт не отмечает.
      if (
        target.closest('.purchase-toggle') !== null &&
        (deps.view.isRenaming() || !isToggleClick(event, deps.list))
      ) {
        event.preventDefault();
      }
      return;
    }
    if (!(target instanceof HTMLInputElement)) {
      return;
    }
    const hit = deps.view.itemFor(target);
    if (hit === null) {
      return;
    }
    if (event.type === 'change' && target.classList.contains('purchase-check')) {
      setCheck(hit, target.checked);
    }
    else if (event.type === 'input' && target.classList.contains('purchase-count')) {
      // Пустое поле или отрицательное число — незаконченный ввод: ждём допустимого количества.
      const value = target.valueAsNumber;
      if (Number.isFinite(value) && value >= 0) {
        setCount(hit, value);
      }
    }
    else if (event.type === 'change' && target.classList.contains('purchase-unit')) {
      setUnit(hit, target.value.trim());
    }
  }

  const app: ShoppingApp = {
    start() {
      if (started) {
        return;
      }
      started = true;
      epoch += 1;

      restore();

      inputListener = () => {
        edit();
      };
      deps.input.addEventListener('input', inputListener);

      listListener = (event) => {
        onListEvent(event);
      };
      deps.list.addEventListener('input', listListener);
      deps.list.addEventListener('change', listListener);
      // Клик слушается в фазе перехвата: отмена переключения должна сработать
      // до того, как метка флажка или сам флажок выполнят действие по клику.
      deps.list.addEventListener('click', listListener, true);

      // Пока есть неотмеченные продукты — отмечаем все; когда отмечены все — снимаем все отметки.
      selectAllListener = () => {
        setAllChecks(!items.every((item) => item.check));
      };
      deps.selectAllButton.addEventListener('click', selectAllListener);

      // Некупленные продукты — текстом в буфер обмена; результат показывается сообщением.
      copyListener = () => {
        copyUnchecked();
      };
      deps.copyButton.addEventListener('click', copyListener);

      // Двойной щелчок по названию открывает правку; Enter и потеря фокуса сохраняют название.
      dblClickListener = (event) => {
        if (deps.view.isRenaming() || !deps.view.isName(event.target)) {
          return;
        }
        const hit = deps.view.itemFor(event.target);
        if (hit !== null) {
          deps.view.beginRename(hit);
        }
      };
      deps.list.addEventListener('dblclick', dblClickListener);
      deps.view.onRename((target, name) => {
        rename(target, name);
      });

      // Отмеченные продукты уходят из списка — с отменой из тоста.
      if (deps.clearCheckedButton !== undefined) {
        clearCheckedListener = () => {
          clearChecked();
        };
        deps.clearCheckedButton.addEventListener('click', clearCheckedListener);
      }

      render();
    },
    stop() {
      if (!started) {
        return;
      }
      started = false;

      if (inputListener !== null) {
        deps.input.removeEventListener('input', inputListener);
        inputListener = null;
      }

      if (selectAllListener !== null) {
        deps.selectAllButton.removeEventListener('click', selectAllListener);
        selectAllListener = null;
      }

      if (copyListener !== null) {
        deps.copyButton.removeEventListener('click', copyListener);
        copyListener = null;
      }

      if (clearCheckedListener !== null && deps.clearCheckedButton !== undefined) {
        deps.clearCheckedButton.removeEventListener('click', clearCheckedListener);
        clearCheckedListener = null;
      }

      if (dblClickListener !== null) {
        deps.list.removeEventListener('dblclick', dblClickListener);
        dblClickListener = null;
      }

      if (listListener !== null) {
        deps.list.removeEventListener('input', listListener);
        deps.list.removeEventListener('change', listListener);
        deps.list.removeEventListener('click', listListener, true);
        listListener = null;
      }
    },
    refresh() {
      if (!started || !storageCurrent) {
        return;
      }
      if (deps.storage.load() === lastSaved) {
        return;
      }
      restore();
      render();
    },
    items() {
      return items;
    },
  };

  return app;
}
