/**
 * Представление окна «Версии данных»: <dialog> со списком версий и кнопкой закрытия.
 * Версии показываются строками — колонкой: срок и момент снимка в одной строке, под ними
 * сводка разделов, под ней кнопка «Что изменится» — предпросмотр отличий версии от текущих
 * данных (по умолчанию свёрнут; состояние живёт в представлении и переживает перерисовки),
 * внизу кнопка «Вернуть» у доступной версии или пояснение у недоступной — так текст не подходит
 * вплотную к кнопке. Окно закрывается кнопкой закрытия и кликом по фону. Строки переиспользуются
 * между отрисовками.
 *
 * Представление только показывает и сообщает о действиях пользователя; восстановление данных
 * выполняет приложение (app/createHistoryApp.ts). DOM строится только через createElement
 * и textContent.
 */
import { NO_VISIBLE_DIFFERENCE, overviewSections, restoreChanges } from '../domain/dataOverview';
import type { ConfigSection, RestoreChange, RestoreSection } from '../domain/dataOverview';
import type { DataSnapshot, HistoryVersion } from '../domain/dataHistory';
import { formatMoment } from '../domain/format';
import { createIcon } from './icons';

/**
 * Текущие данные браузера по ключам конфигурации — с ними версия сравнивается в предпросмотре;
 * null — хранилище недоступно, предпросмотра нет.
 */
export type HistoryCurrentData = ReadonlyMap<string, string | null> | null;

/** Подпись кнопки предпросмотра; число изменений — рядом, в счётчике. */
const PREVIEW_LABEL = 'Что изменится';

/** Элементы окна — из разметки страницы; прочие находятся по id внутри них. */
export interface HistoryViewElements {
  /** Окно: <dialog> со списком версий и кнопкой закрытия. */
  readonly dialog: HTMLDialogElement;
}

/** Параметры представления. */
export interface HistoryViewOptions {
  /** Разделы данных с названиями: ими описывается содержимое каждой версии и её отличия от текущих данных. */
  readonly sections: readonly ConfigSection[];
}

/** Представление окна «Версии данных». */
export interface HistoryView {
  /**
   * Показывает версии — по строке на каждую, в полученном порядке; открытое окно обновляется.
   * `current` — текущие данные: с ними каждая доступная версия сравнивается в предпросмотре.
   */
  render(versions: readonly HistoryVersion[], now: Date, current: HistoryCurrentData): void;
  /** Открывает окно; фокус — на первой кнопке «Вернуть», которую можно нажать, иначе на кнопке закрытия. */
  open(): void;
  close(): void;
  isOpen(): boolean;
  /** Пользователь нажал «Вернуть» у версии; возвращает функцию отписки. */
  onRestore(listener: (version: HistoryVersion) => void): () => void;
}

/** Кнопка «Что изменится» и список отличий версии от текущих данных — предпросмотр возврата. */
interface VersionPreview {
  readonly toggle: HTMLButtonElement;
  /** Число изменений в подписи кнопки; скрыто, когда видимых изменений нет. */
  readonly count: HTMLSpanElement;
  /** Список изменившихся разделов; скрыт, пока предпросмотр свёрнут. */
  readonly changes: HTMLUListElement;
}

/** Строка версии: элемент списка и его части; хвост — кнопка или примечание — сменяется с доступностью. */
interface VersionRow {
  readonly item: HTMLLIElement;
  readonly title: HTMLSpanElement;
  readonly time: HTMLSpanElement;
  readonly summary: HTMLSpanElement;
  /** Предпросмотр; показывает отрисовка — только у доступной версии с отличиями от текущих данных. */
  readonly preview: VersionPreview;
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
  /** Сроки с развёрнутым предпросмотром: переживает перерисовки, в хранилище не сохраняется. */
  const expanded = new Set<string>();
  /** Версии с последней отрисовки — по строке на срок. */
  let versions: readonly HistoryVersion[] = [];
  const latest = new Map<string, HistoryVersion>();

  /** Элемент-строка с текстом. */
  function textSpan(className: string, text: string): HTMLSpanElement {
    const span = document.createElement('span');
    span.className = className;
    span.textContent = text;
    return span;
  }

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

  /** Строка одного изменения: пометка «+» / «−» / «~», у задачи — кружок-отметка, название и пояснение. */
  function buildChange(change: RestoreChange): HTMLLIElement {
    const li = document.createElement('li');
    const task = change.done !== null;
    li.className = task ? 'history-change' : 'history-change history-change-plain';
    li.dataset['kind'] = change.kind;
    li.dataset['done'] = String(change.done === true);

    const marker = textSpan('history-change-marker', change.kind === 'added' ? '+' : change.kind === 'removed' ? '−' : '~');
    marker.setAttribute('aria-hidden', 'true');
    li.append(marker);

    if (task) {
      // Кружок-отметка — какой задача станет после возврата; у выполненной заливается и носит галочку.
      const check = textSpan('history-change-check', '');
      check.setAttribute('aria-hidden', 'true');
      if (change.done === true) {
        check.append(createIcon(document, 'check'));
      }
      li.append(check);
    }

    const body = document.createElement('span');
    body.className = 'history-change-body';
    body.append(textSpan('history-change-title', change.title), textSpan('history-change-note', change.note));
    li.append(body);
    return li;
  }

  /** Раздел предпросмотра: название и изменения по записям; записей без видимых отличий — общее пояснение. */
  function buildSection(section: RestoreSection): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'history-change-section';
    li.dataset['section'] = section.key;
    li.append(textSpan('history-change-section-title', section.label));
    if (section.changes.length === 0) {
      li.append(textSpan('history-change-empty', NO_VISIBLE_DIFFERENCE));
      return li;
    }
    const changes = document.createElement('ul');
    changes.className = 'history-change-list';
    for (const change of section.changes) {
      changes.append(buildChange(change));
    }
    li.append(changes);
    return li;
  }

  /** Строит строку срока: заголовок (срок и момент снимка в одной строке), сводку; хвост добавляет отрисовка. */
  function createRow(id: string): VersionRow {
    const title = textSpan('history-item-title', '');
    const time = textSpan('history-item-time', '');
    const heading = document.createElement('div');
    heading.className = 'history-item-heading';
    heading.append(title, time);
    const summary = textSpan('history-item-summary', '');
    const main = document.createElement('div');
    main.className = 'history-item-main';
    main.append(heading, summary);

    // Предпросмотр отличий от текущих данных: кнопка-заголовок и список изменившихся разделов.
    const marker = document.createElement('span');
    marker.className = 'history-item-toggle-marker';
    marker.setAttribute('aria-hidden', 'true');
    marker.append(createIcon(document, 'chevron-down'));
    const label = textSpan('history-item-toggle-label', PREVIEW_LABEL);
    const count = textSpan('history-item-toggle-count', '');
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'history-item-toggle';
    toggle.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.append(marker, label, count);
    const changes = document.createElement('ul');
    changes.className = 'history-changes';
    changes.id = `history-changes-${id}`;
    changes.hidden = true;
    toggle.setAttribute('aria-controls', changes.id);
    toggle.addEventListener('click', () => {
      const open = !expanded.has(id);
      if (open) {
        expanded.add(id);
      } else {
        expanded.delete(id);
      }
      toggle.setAttribute('aria-expanded', String(open));
      changes.hidden = !open;
    });

    const item = document.createElement('li');
    item.className = 'history-item';
    item.append(main, toggle, changes);
    list.append(item);
    const row: VersionRow = { item, title, time, summary, preview: { toggle, count, changes }, tail: null, available: null };
    rows.set(id, row);
    return row;
  }

  /**
   * Обновляет предпросмотр строки: кнопка и список — только у доступной версии, когда текущие
   * данные известны и отличаются от неё; развёрнутость — состояние представления.
   */
  function renderPreview(row: VersionRow, version: HistoryVersion, current: HistoryCurrentData): void {
    const { toggle, count, changes } = row.preview;
    const snapshot = version.snapshot;
    const sections = version.availability === 'available' && snapshot !== null && current !== null
      ? restoreChanges(options.sections, current, snapshot.data)
      : [];
    const open = expanded.has(version.tier.id);
    const total = sections.reduce((sum, section) => sum + section.changes.length, 0);

    toggle.hidden = sections.length === 0;
    toggle.setAttribute('aria-expanded', String(open));
    changes.hidden = !open || sections.length === 0;
    count.textContent = String(total);
    count.hidden = total === 0;

    changes.textContent = '';
    for (const section of sections) {
      changes.append(buildSection(section));
    }
  }

  /** Обновляет строку на месте: заменённая кнопка потеряла бы фокус. */
  function renderRow(version: HistoryVersion, now: Date, current: HistoryCurrentData): void {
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

    renderPreview(row, version, current);
  }

  function render(next: readonly HistoryVersion[], now: Date, current: HistoryCurrentData): void {
    versions = next;
    latest.clear();
    const ids = new Set(next.map((version) => version.tier.id));
    // Сроков, которых больше нет в списке, в окне тоже нет — вместе с их предпросмотром.
    for (const [id, row] of rows) {
      if (!ids.has(id)) {
        row.item.remove();
        rows.delete(id);
        expanded.delete(id);
      }
    }
    for (const version of next) {
      latest.set(version.tier.id, version);
      renderRow(version, now, current);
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
