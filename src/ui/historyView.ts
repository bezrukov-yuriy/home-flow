/**
 * Представление окна «Версии данных»: <dialog> со списком версий и кнопкой закрытия.
 * Версии показываются строками — колонкой: срок и момент снимка в одной строке, под ними
 * сводка разделов, внизу кнопка «Вернуть» у доступной версии или пояснение у недоступной —
 * так текст не подходит вплотную к кнопке. Окно закрывается кнопкой закрытия и кликом по фону.
 * Строки переиспользуются между отрисовками.
 *
 * Представление только показывает и сообщает о действиях пользователя; восстановление данных
 * выполняет приложение (app/createHistoryApp.ts). DOM строится только через createElement
 * и textContent.
 */
import { overviewSections } from '../domain/dataOverview';
import type { ConfigSection } from '../domain/dataOverview';
import type { DataSnapshot, HistoryVersion } from '../domain/dataHistory';
import { formatMoment } from '../domain/format';

/** Элементы окна — из разметки страницы; прочие находятся по id внутри них. */
export interface HistoryViewElements {
  /** Окно: <dialog> со списком версий и кнопкой закрытия. */
  readonly dialog: HTMLDialogElement;
}

/** Параметры представления. */
export interface HistoryViewOptions {
  /** Разделы данных с названиями: ими описывается содержимое каждой версии. */
  readonly sections: readonly ConfigSection[];
}

/** Представление окна «Версии данных». */
export interface HistoryView {
  /** Показывает версии — по строке на каждую, в полученном порядке; открытое окно обновляется. */
  render(versions: readonly HistoryVersion[], now: Date): void;
  /** Открывает окно; фокус — на первой кнопке «Вернуть», которую можно нажать, иначе на кнопке закрытия. */
  open(): void;
  close(): void;
  isOpen(): boolean;
  /** Пользователь нажал «Вернуть» у версии; возвращает функцию отписки. */
  onRestore(listener: (version: HistoryVersion) => void): () => void;
}

/** Строка версии: элемент списка и его части; хвост — кнопка или примечание — сменяется с доступностью. */
interface VersionRow {
  readonly item: HTMLLIElement;
  readonly title: HTMLSpanElement;
  readonly time: HTMLSpanElement;
  readonly summary: HTMLSpanElement;
  /** Кнопка «Вернуть» у доступной версии, примечание — у недоступной. */
  tail: HTMLElement | null;
  /** Доступность, с которой построен хвост; null — строка ещё не отрисована. */
  available: boolean | null;
}

/** Находит элемент внутри root; ошибка — если разметка страницы не согласована с представлением. */
function required<T extends Element>(root: ParentNode, selector: string, constructor: { new (): T }): T {
  const element = root.querySelector(selector);
  if (!(element instanceof constructor)) {
    throw new Error(`Не найден элемент ${selector}`);
  }
  return element;
}

/** Создаёт представление окна «Версии данных» из элементов страницы. */
export function createHistoryView(elements: HistoryViewElements, options: HistoryViewOptions): HistoryView {
  const { dialog } = elements;
  const list = required(dialog, '#history-list', HTMLElement);
  const closeButton = required(dialog, '#history-close', HTMLButtonElement);

  const rows = new Map<string, VersionRow>();
  const restoreListeners = new Set<(version: HistoryVersion) => void>();
  /** Версии с последней отрисовки — по строке на срок. */
  let versions: readonly HistoryVersion[] = [];
  const latest = new Map<string, HistoryVersion>();

  /** Сводка снимка: «Расписание: 5 · Задачи: 3 · Покупки: 10». */
  function summaryText(snapshot: DataSnapshot): string {
    return overviewSections(options.sections, snapshot.data)
      .map((section) => `${section.label}: ${section.count}`)
      .join(' · ');
  }

  /** Доступное имя кнопки «Вернуть»: срок и момент снимка поясняют действие. */
  function buttonLabel(version: HistoryVersion, timeText: string): string {
    return `Вернуть данные к версии: ${version.tier.label} (${timeText})`;
  }

  /** Строит хвост строки: кнопку «Вернуть» у доступной версии, примечание — у недоступной. */
  function createTail(version: HistoryVersion, timeText: string): HTMLElement {
    if (version.availability !== 'available') {
      const note = document.createElement('span');
      note.className = 'history-item-note';
      note.textContent = version.availability === 'missing' ? 'Версии нет: данные изменены позже' : 'Совпадает с текущими данными';
      return note;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'auth-button history-item-button';
    button.textContent = 'Вернуть';
    button.title = buttonLabel(version, timeText);
    button.setAttribute('aria-label', button.title);
    button.addEventListener('click', () => {
      // Строка переживает перерисовки: слушателям уходит версия с последней отрисовки.
      const current = latest.get(version.tier.id);
      if (current === undefined || current.availability !== 'available') {
        return;
      }
      for (const listener of restoreListeners) {
        listener(current);
      }
    });
    return button;
  }

  /** Строит строку срока: заголовок (срок и момент снимка в одной строке), сводку; хвост добавляет отрисовка. */
  function createRow(id: string): VersionRow {
    const title = document.createElement('span');
    title.className = 'history-item-title';
    const time = document.createElement('span');
    time.className = 'history-item-time';
    const heading = document.createElement('div');
    heading.className = 'history-item-heading';
    heading.append(title, time);
    const summary = document.createElement('span');
    summary.className = 'history-item-summary';
    const main = document.createElement('div');
    main.className = 'history-item-main';
    main.append(heading, summary);
    const item = document.createElement('li');
    item.className = 'history-item';
    item.append(main);
    list.append(item);
    const row: VersionRow = { item, title, time, summary, tail: null, available: null };
    rows.set(id, row);
    return row;
  }

  /** Обновляет строку на месте: заменённая кнопка потеряла бы фокус. */
  function renderRow(version: HistoryVersion, now: Date): void {
    const row = rows.get(version.tier.id) ?? createRow(version.tier.id);
    const snapshot = version.snapshot;
    const timeText = snapshot === null ? '' : formatMoment(now, new Date(snapshot.at));

    row.title.textContent = version.tier.label;
    row.time.textContent = timeText;
    row.time.hidden = snapshot === null;
    row.summary.textContent = snapshot === null ? '' : summaryText(snapshot);
    row.summary.hidden = snapshot === null;

    const available = version.availability === 'available';
    row.item.dataset['tier'] = version.tier.id;
    row.item.dataset['availability'] = version.availability;
    row.item.classList.toggle('history-item-unavailable', !available);
    if (row.tail === null || row.available !== available) {
      row.tail?.remove();
      row.tail = createTail(version, timeText);
      row.available = available;
      row.item.append(row.tail);
    } else if (available) {
      // Кнопка та же — обновляется только её имя: момент снимка считают от нового now.
      row.tail.title = buttonLabel(version, timeText);
      row.tail.setAttribute('aria-label', row.tail.title);
    }
  }

  function render(next: readonly HistoryVersion[], now: Date): void {
    versions = next;
    latest.clear();
    const ids = new Set(next.map((version) => version.tier.id));
    // Сроков, которых больше нет в списке, в окне тоже нет.
    for (const [id, row] of rows) {
      if (!ids.has(id)) {
        row.item.remove();
        rows.delete(id);
      }
    }
    for (const version of next) {
      latest.set(version.tier.id, version);
      renderRow(version, now);
    }
  }

  /** Куда переходит фокус при открытии: кнопка «Вернуть» первой доступной версии, иначе кнопка закрытия. */
  function focusFirst(): void {
    for (const version of versions) {
      const tail = rows.get(version.tier.id)?.tail;
      if (version.availability === 'available' && tail !== null && tail !== undefined) {
        tail.focus();
        return;
      }
    }
    closeButton.focus();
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
    onRestore(listener) {
      restoreListeners.add(listener);
      return () => {
        restoreListeners.delete(listener);
      };
    },
  };
}
