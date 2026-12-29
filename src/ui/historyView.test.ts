import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHistoryView } from './historyView';
import type { HistoryView, HistoryViewElements } from './historyView';
import { HISTORY_TIERS } from '../domain/dataHistory';

/** Сужает T | null к T после проверки expect().not.toBeNull(). */
function notNull<T>(value: T | null): NonNullable<T> {
  expect(value).not.toBeNull();
  return value as NonNullable<T>;
}
import { formatMoment } from '../domain/format';
import { NO_VISIBLE_DIFFERENCE, overviewSections } from '../domain/dataOverview';

/** Загружает разметку окна истории из plan.html. */
function loadHistoryMarkup(): void {
  const html = readFileSync('plan.html', 'utf8');
  const dialog = /<dialog id="history-dialog"[\s\S]*?<\/dialog>/.exec(html)?.[0] ?? '';
  document.body.innerHTML = dialog;
}

function element<T extends HTMLElement>(id: string, constructor: { new (): T }): T {
  const found = document.getElementById(id);
  if (!(found instanceof constructor)) {
    throw new Error(`в разметке страницы нет элемента #${id}`);
  }
  return found;
}

function elements(): HistoryViewElements {
  return {
    dialog: element('history-dialog', HTMLDialogElement),
  };
}

const SECTIONS = [
  { key: 'day-schedule', label: 'Расписание' },
  { key: 'todo-list', label: 'Задачи' },
  { key: 'daily-list', label: 'Ежедневные задачи' },
  { key: 'shopping-list', label: 'Покупки' },
];

const firstTier = HISTORY_TIERS[0];
if (firstTier === undefined) {
  throw new Error('HISTORY_TIERS must have at least one tier');
}

function makeSnapshot(at: number): import('../domain/dataHistory').DataSnapshot {
  return {
    at,
    sealed: false,
    data: new Map<string, string | null>([
      ['day-schedule', '[{"icon":"🌅","title":"встать","time":"09:00"},{"icon":"🚿","title":"душ","time":"09:15"}]'],
      ['todo-list', '[{"check":false,"title":"Купить молоко","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""}]'],
      ['daily-list', '[{"check":false,"title":"Помыть пол","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""}]'],
      ['shopping-list', 'огурцы - 1 кг\nмолоко - 5л'],
    ]),
  };
}

describe('createHistoryView', () => {
  let view: HistoryView;
  let dialog: HTMLDialogElement;

  beforeEach(() => {
    loadHistoryMarkup();
    ({ dialog } = elements());
    view = createHistoryView(elements(), { sections: SECTIONS });
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('is built from the page markup; a missing element is named in the error', () => {
    document.getElementById('history-list')?.remove();
    expect(() => createHistoryView(elements(), { sections: SECTIONS })).toThrow('#history-list');
  });

  it('renders versions with one row per tier, correct data-tier and data-availability', () => {
    const now = new Date(2026, 11, 22, 12, 0, 0);
    const snapshots = HISTORY_TIERS.map((tier) => ({
      tier,
      snapshot: makeSnapshot(now.getTime() - tier.offsetMs - 10_000),
      availability: 'available' as const,
    }));

    view.render(snapshots, now, null);

    const items = [...dialog.querySelectorAll('.history-item')] as HTMLLIElement[];
    expect(items.length).toBe(5);
    for (let i = 0; i < HISTORY_TIERS.length; i++) {
      const item = items[i];
      expect(item?.dataset['tier']).toBe(HISTORY_TIERS[i]?.id);
      expect(item?.dataset['availability']).toBe('available');
      expect(item?.classList.contains('history-item-unavailable')).toBe(false);
    }
  });

  it('each row has title, time via formatMoment, summary text', () => {
    const now = new Date(2026, 11, 22, 12, 0, 0);
    const snapAt = now.getTime() - 600_000; // 10m ago for the first tier
    const snapshot = makeSnapshot(snapAt);
    const versions = [
      {
      tier: firstTier,
      snapshot,
      availability: 'available' as const,
    },
  ];

  view.render(versions, now, null);

  const item = notNull(dialog.querySelector('.history-item') as HTMLLIElement | null);
  const title = item.querySelector('.history-item-title');
  expect(title?.textContent).toBe(firstTier.label);

  const timeEl = item.querySelector('.history-item-time') as HTMLElement | null;
  expect(timeEl?.hidden).toBe(false);
  expect(timeEl?.textContent).toBe(formatMoment(now, new Date(snapAt)));

  const summaryEl = item.querySelector('.history-item-summary') as HTMLElement | null;
  expect(summaryEl?.hidden).toBe(false);
    const expectedSummary = overviewSections(SECTIONS, snapshot.data)
      .map((s) => `${s.label}: ${s.count}`)
      .join(' · ');
    expect(summaryEl?.textContent).toBe(expectedSummary);
  });

  it('the row is a column: tier and moment share one heading, the summary follows, the tail is last', () => {
    const now = new Date(2026, 11, 22, 12, 0, 0);
    const snapAt = now.getTime() - 600_000;
    const versions: import('../domain/dataHistory').HistoryVersion[] = [
      { tier: firstTier, snapshot: makeSnapshot(snapAt), availability: 'available' },
      { tier: notNull(HISTORY_TIERS[1]), snapshot: makeSnapshot(snapAt), availability: 'same' },
    ];

    view.render(versions, now, null);

    const items = [...dialog.querySelectorAll('.history-item')] as HTMLLIElement[];
    for (const item of items) {
      const main = item.firstElementChild;
      expect(main?.classList.contains('history-item-main')).toBe(true);
      const heading = main?.querySelector('.history-item-heading');
      expect(heading?.querySelector('.history-item-title')).not.toBeNull();
      expect(heading?.querySelector('.history-item-time')).not.toBeNull();
      expect(heading?.querySelector('.history-item-summary')).toBeNull();
      expect(main?.querySelector('.history-item-summary')).not.toBeNull();
    }

    // Хвост строки — после основного блока: кнопка у доступной версии, примечание у недоступной
    const available = notNull(items[0]);
    expect(available.lastElementChild?.classList.contains('history-item-button')).toBe(true);
    expect(available.lastElementChild?.classList.contains('history-item-note')).toBe(false);
    const same = notNull(items[1]);
    expect(same.lastElementChild?.classList.contains('history-item-note')).toBe(true);
  });

  it('available row has a "Вернуть" button with correct aria-label and title', () => {
    const now = new Date(2026, 11, 22, 12, 0, 0);
    const snapAt = now.getTime() - 600_000;
    const snapshot = makeSnapshot(snapAt);
    const versions = [
      {
        tier: firstTier,
        snapshot,
        availability: 'available' as const,
      },
    ];

    view.render(versions, now, null);

    const item = notNull(dialog.querySelector('.history-item') as HTMLElement | null);
    const button = notNull(item.querySelector('.history-item-button') as HTMLButtonElement | null);
    expect(button.textContent).toBe('Вернуть');
    const timeStr = formatMoment(now, new Date(snapAt));
    expect(button.title).toBe(`Вернуть данные к версии: ${firstTier.label} (${timeStr})`);
    expect(button.getAttribute('aria-label')).toBe(button.title);
  });

  it('unavailable rows show note instead of button', () => {
    const now = new Date(2026, 11, 22, 12, 0, 0);
    const secondTier = HISTORY_TIERS[1];
    if (secondTier === undefined) {
      return;
    }
    const versions: import('../domain/dataHistory').HistoryVersion[] = [
      {
        tier: firstTier,
        snapshot: null,
        availability: 'missing' as const,
      },
      {
        tier: secondTier,
        snapshot: makeSnapshot(now.getTime() - 3_700_000),
        availability: 'same' as const,
      },
    ];

    view.render(versions, now, null);

    const items = [...dialog.querySelectorAll('.history-item')] as HTMLLIElement[];
    // missing
    const itemMissing = items[0];
    expect(itemMissing?.classList.contains('history-item-unavailable')).toBe(true);
    expect(itemMissing?.querySelector('.history-item-button')).toBeNull();
    const noteMissing = itemMissing?.querySelector('.history-item-note');
    expect(noteMissing?.textContent).toBe('Версии нет: данные изменены позже');

    // same
    const itemSame = items[1];
    expect(itemSame?.classList.contains('history-item-unavailable')).toBe(true);
    expect(itemSame?.querySelector('.history-item-button')).toBeNull();
    const noteSame = itemSame?.querySelector('.history-item-note');
    expect(noteSame?.textContent).toBe('Совпадает с текущими данными');
  });

  it('rows are reused between renders (same element instance)', () => {
    const now = new Date(2026, 11, 22, 12, 0, 0);
    const snapshot1 = makeSnapshot(now.getTime() - 600_000);
    const versions1 = [
      {
        tier: firstTier,
        snapshot: snapshot1,
        availability: 'available' as const,
      },
    ];

    view.render(versions1, now, null);
    const firstItem = dialog.querySelector('.history-item');

    const snapshot2 = makeSnapshot(now.getTime() - 3_700_000);
    const versions2 = [
      {
        tier: firstTier,
        snapshot: snapshot2,
        availability: 'available' as const,
      },
    ];

    view.render(versions2, now, null);
    expect(dialog.querySelector('.history-item')).toBe(firstItem);
  });

  it('a row switching from available to unavailable loses its button', () => {
    const now = new Date(2026, 11, 22, 12, 0, 0);
    const snapshot = makeSnapshot(now.getTime() - 600_000);
    const versionsAvailable = [
      {
        tier: firstTier,
        snapshot,
        availability: 'available' as const,
      },
    ];

    view.render(versionsAvailable, now, null);
    let item = dialog.querySelector('.history-item') as HTMLLIElement;
    expect(item.querySelector('.history-item-button')).not.toBeNull();

    const versionsUnavailable = [
      {
        tier: firstTier,
        snapshot,
        availability: 'same' as const,
      },
    ];

    view.render(versionsUnavailable, now, null);
    item = dialog.querySelector('.history-item') as HTMLLIElement;
    expect(item.querySelector('.history-item-button')).toBeNull();
    expect(item.querySelector('.history-item-note')?.textContent).toBe('Совпадает с текущими данными');
  });

  it('onRestore receives the version passed to the latest render and stops after unsubscribing', () => {
    const now = new Date(2026, 11, 22, 12, 0, 0);
    const snapshot = makeSnapshot(now.getTime() - 600_000);
    const version: import('../domain/dataHistory').HistoryVersion = {
      tier: firstTier,
      snapshot,
      availability: 'available' as const,
    };

    view.render([version], now, null);
    const listener = vi.fn<(v: import('../domain/dataHistory').HistoryVersion) => void>();
    view.onRestore(listener);

    const button = dialog.querySelector('.history-item-button') as HTMLButtonElement;
    button.click();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(version);

    // Unsubscribe
    view.onRestore(listener)();
    button.click();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('the button of a reused row reports the version of the latest render, not the one it was built with', () => {
    const now = new Date(2026, 11, 22, 12, 0, 0);
    const first = makeSnapshot(now.getTime() - 600_000);
    const second = makeSnapshot(now.getTime() - 700_000);
    view.render([{ tier: firstTier, snapshot: first, availability: 'available' }], now, null);
    const button = dialog.querySelector('.history-item-button') as HTMLButtonElement;
    const listener = vi.fn<(version: import('../domain/dataHistory').HistoryVersion) => void>();
    view.onRestore(listener);

    view.render([{ tier: firstTier, snapshot: second, availability: 'available' }], now, null);
    // Строка и кнопка те же — имя кнопки называет новый снимок, слушателю уходит новая версия.
    expect(dialog.querySelector('.history-item-button')).toBe(button);
    expect(button.title).toBe(`Вернуть данные к версии: ${firstTier.label} (${formatMoment(now, new Date(second.at))})`);
    button.click();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]?.[0]?.snapshot).toBe(second);
  });

  it('open() focuses the first available button, else the close button', () => {
    const now = new Date(2026, 11, 22, 12, 0, 0);
    const snapshot = makeSnapshot(now.getTime() - 600_000);

    // Available version
    const versionsAvailable = [
      {
        tier: firstTier,
        snapshot,
        availability: 'available' as const,
      },
    ];

    view.render(versionsAvailable, now, null);
    view.open();
    expect(document.activeElement).toBe(dialog.querySelector('.history-item-button'));

    dialog.close();

    // No available versions
    const versionsUnavailable = [
      {
        tier: firstTier,
        snapshot: null,
        availability: 'missing' as const,
      },
    ];

    view.render(versionsUnavailable, now, null);
    view.open();
    expect(document.activeElement).toBe(element('history-close', HTMLButtonElement));
  });

  it('the close button closes the dialog', () => {
    view.open();
    expect(view.isOpen()).toBe(true);

    element('history-close', HTMLButtonElement).click();
    expect(view.isOpen()).toBe(false);
  });

  it('a backdrop click closes the dialog', () => {
    view.open();
    expect(view.isOpen()).toBe(true);

    dialog.click();
    expect(view.isOpen()).toBe(false);
  });

  it('a click inside the dialog does not close it', () => {
    view.open();
    expect(view.isOpen()).toBe(true);

    const item = dialog.querySelector('.history-item') as HTMLElement | null;
    if (item) {
      item.click();
    } else {
      (dialog.querySelector('.history-item-title') as HTMLElement | null)?.click();
    }
    expect(view.isOpen()).toBe(true);
  });

  it('isOpen returns the dialog open state', () => {
    expect(view.isOpen()).toBe(false);
    view.open();
    expect(view.isOpen()).toBe(true);
    view.close();
    expect(view.isOpen()).toBe(false);
  });

  it('time and summary are hidden when there is no snapshot', () => {
    const now = new Date(2026, 11, 22, 12, 0, 0);
    const versions: import('../domain/dataHistory').HistoryVersion[] = [
      {
        tier: firstTier,
        snapshot: null,
        availability: 'missing' as const,
      },
    ];

    view.render(versions, now, null);

    const item = notNull(dialog.querySelector('.history-item') as HTMLLIElement | null);
    const timeEl = item.querySelector('.history-item-time') as HTMLElement | null;
    expect(timeEl?.hidden).toBe(true);
    const summaryEl = item.querySelector('.history-item-summary') as HTMLElement | null;
    expect(summaryEl?.hidden).toBe(true);
  });

  it('data-tier and data-availability are set correctly on each item', () => {
    const now = new Date(2026, 11, 22, 12, 0, 0);
    const versions: import('../domain/dataHistory').HistoryVersion[] = HISTORY_TIERS.map((tier) => ({
      tier,
      snapshot: tier.id === '10m' ? makeSnapshot(now.getTime() - 600_000) : null,
      availability: tier.id === '10m' ? 'available' : 'missing' as const,
    }));

    view.render(versions, now, null);

    const items = [...dialog.querySelectorAll('.history-item')] as HTMLLIElement[];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      expect(item?.dataset['tier']).toBe(HISTORY_TIERS[i]?.id);
      expect(item?.dataset['availability']).toBe(versions[i]?.availability);
    }
  });

  describe('preview of the changes relative to the current data', () => {
    /** Разделы, как в main.ts: у разделов задач изменения — строки-задачи с кружком-отметкой. */
    const PREVIEW_SECTIONS = [
      { key: 'day-schedule', label: 'Расписание' },
      { key: 'todo-list', label: 'Задачи', tasks: true },
      { key: 'daily-list', label: 'Ежедневные задачи', tasks: true },
      { key: 'shopping-list', label: 'Покупки' },
    ];

    beforeEach(() => {
      view = createHistoryView(elements(), { sections: PREVIEW_SECTIONS });
    });

    const SCHEDULE = '[{"icon":"🌅","title":"встать","time":"09:00"},{"icon":"🚿","title":"душ","time":"09:15"}]';
    const DAILY = '[{"check":false,"title":"Помыть пол","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""}]';
    const CURRENT = new Map<string, string | null>([
      ['day-schedule', SCHEDULE],
      ['todo-list', '[{"check":false,"title":"Купить молоко","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""},{"check":false,"title":"Полить цветы","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""}]'],
      ['daily-list', DAILY],
      ['shopping-list', '[{"name":"огурцы","count":1,"unit":"кг","check":false},{"name":"молоко","count":5,"unit":"л","check":false}]'],
    ]);
    /** Версия «10 минут назад»: «Купить молоко» была выполненной, молока в покупках не было. */
    const VERSION_DATA = new Map<string, string | null>([
      ['day-schedule', SCHEDULE],
      ['todo-list', '[{"check":true,"title":"Купить молоко","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""},{"check":false,"title":"Полить цветы","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""}]'],
      ['daily-list', DAILY],
      ['shopping-list', '[{"name":"огурцы","count":1,"unit":"кг","check":false}]'],
    ]);

    const renderVersion = (
      now: Date,
      data: Map<string, string | null>,
      availability: 'available' | 'same' = 'available',
      current: ReadonlyMap<string, string | null> | null = CURRENT,
    ): HTMLLIElement => {
      view.render([{ tier: notNull(HISTORY_TIERS[0]), snapshot: { at: now.getTime() - 600_000, sealed: false, data }, availability }], now, current);
      return notNull(dialog.querySelector('.history-item') as HTMLLIElement | null);
    };

    it('an available version gets a collapsed toggle «Что изменится» with the number of changes and a hidden list', () => {
      const now = new Date(2026, 11, 22, 12, 0, 0);
      const item = renderVersion(now, VERSION_DATA);

      const toggle = notNull(item.querySelector('.history-item-toggle') as HTMLButtonElement | null);
      expect(toggle.hidden).toBe(false);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(toggle.querySelector('.history-item-toggle-label')?.textContent).toBe('Что изменится');
      // Изменения: «Купить молоко» станет выполненной, молоко из покупок исчезнет — 2
      const count = notNull(item.querySelector('.history-item-toggle-count') as HTMLElement | null);
      expect(count.hidden).toBe(false);
      expect(count.textContent).toBe('2');
      const changes = notNull(item.querySelector('.history-changes') as HTMLUListElement | null);
      expect(changes.hidden).toBe(true);
      expect(toggle.getAttribute('aria-controls')).toBe(changes.id);
      expect(document.getElementById(changes.id)).toBe(changes);
      // Кнопка и список — между основным блоком и кнопкой «Вернуть», которая остаётся последней
      expect(item.children[1]).toBe(toggle);
      expect(item.children[2]).toBe(changes);
      expect(item.lastElementChild?.classList.contains('history-item-button')).toBe(true);
    });

    it('a click expands the preview: changed sections with rows — marker, a check circle for tasks, title and note; a second click collapses it', () => {
      const now = new Date(2026, 11, 22, 12, 0, 0);
      const item = renderVersion(now, VERSION_DATA);
      const toggle = notNull(item.querySelector('.history-item-toggle') as HTMLButtonElement | null);
      const changes = notNull(item.querySelector('.history-changes') as HTMLUListElement | null);

      toggle.click();
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(changes.hidden).toBe(false);

      const sections = [...changes.querySelectorAll('.history-change-section')] as HTMLLIElement[];
      expect(sections.map((section) => section.dataset['section'])).toEqual(['todo-list', 'shopping-list']);
      expect(sections.map((section) => section.querySelector('.history-change-section-title')?.textContent)).toEqual(['Задачи', 'Покупки']);

      // Задача — строка с кружком-отметкой: после возврата задача станет выполненной
      const task = notNull(sections[0]?.querySelector('.history-change') as HTMLLIElement | null);
      expect(task.dataset['kind']).toBe('changed');
      expect(task.dataset['done']).toBe('true');
      expect(task.classList.contains('history-change-plain')).toBe(false);
      expect(task.querySelector('.history-change-marker')?.textContent).toBe('~');
      expect(task.querySelector('.history-change-marker')?.getAttribute('aria-hidden')).toBe('true');
      expect(notNull(task.querySelector('.history-change-check') as HTMLElement | null).querySelector('svg.icon')).not.toBeNull();
      expect(task.querySelector('.history-change-title')?.textContent).toBe('Купить молоко');
      expect(task.querySelector('.history-change-note')?.textContent).toBe('сейчас не выполнена, в версии выполнена');

      // Продукт — строка без кружка
      const product = notNull(sections[1]?.querySelector('.history-change') as HTMLLIElement | null);
      expect(product.dataset['kind']).toBe('removed');
      expect(product.classList.contains('history-change-plain')).toBe(true);
      expect(product.querySelector('.history-change-check')).toBeNull();
      expect(product.querySelector('.history-change-marker')?.textContent).toBe('−');
      expect(product.querySelector('.history-change-title')?.textContent).toBe('молоко');
      expect(product.querySelector('.history-change-note')?.textContent).toBe('исчезнет');

      toggle.click();
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(changes.hidden).toBe(true);
    });

    it('added and removed tasks carry markers, notes and the check circle of their state', () => {
      const now = new Date(2026, 11, 22, 12, 0, 0);
      const current = new Map<string, string | null>([
        ...VERSION_DATA,
        ['todo-list', '[{"check":false,"title":"Купить молоко","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""},{"check":true,"title":"Вынести мусор","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""}]'],
      ]);
      const data = new Map<string, string | null>([
        ...VERSION_DATA,
        ['todo-list', '[{"check":false,"title":"Купить молоко","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""},{"check":false,"title":"Позвонить врачу","dateStart":"2026-12-15T09:00:00.000Z","dateEnd":""}]'],
      ]);
      const item = renderVersion(now, data, 'available', current);
      notNull(item.querySelector('.history-item-toggle') as HTMLButtonElement | null).click();

      const rows = [...item.querySelectorAll('.history-change')] as HTMLLIElement[];
      // Внутри раздела: появившиеся, затем исчезнувшие
      expect(rows.map((row) => row.dataset['kind'])).toEqual(['added', 'removed']);

      const added = notNull(rows[0]);
      expect(added.dataset['done']).toBe('false');
      expect(added.querySelector('.history-change-marker')?.textContent).toBe('+');
      expect(notNull(added.querySelector('.history-change-check') as HTMLElement | null).querySelector('svg')).toBeNull();
      expect(added.querySelector('.history-change-title')?.textContent).toBe('Позвонить врачу');
      expect(added.querySelector('.history-change-note')?.textContent).toBe('появится');

      const removed = notNull(rows[1]);
      // Исчезающая задача сохраняет в кружке свою текущую отметку
      expect(removed.dataset['done']).toBe('true');
      expect(notNull(removed.querySelector('.history-change-check') as HTMLElement | null).querySelector('svg.icon')).not.toBeNull();
      expect(removed.querySelector('.history-change-title')?.textContent).toBe('Вынести мусор');
      expect(removed.querySelector('.history-change-note')?.textContent).toBe('исчезнет');
    });

    it('a section whose records are the same but reordered shows the general note and no count', () => {
      const now = new Date(2026, 11, 22, 12, 0, 0);
      const data = new Map(CURRENT).set('shopping-list', '[{"name":"молоко","count":5,"unit":"л","check":false},{"name":"огурцы","count":1,"unit":"кг","check":false}]');
      const item = renderVersion(now, data);

      const toggle = notNull(item.querySelector('.history-item-toggle') as HTMLButtonElement | null);
      expect(toggle.hidden).toBe(false);
      expect((item.querySelector('.history-item-toggle-count') as HTMLElement | null)?.hidden).toBe(true);
      toggle.click();

      const section = notNull(item.querySelector('.history-change-section') as HTMLLIElement | null);
      expect(section.dataset['section']).toBe('shopping-list');
      expect(section.querySelector('.history-change-empty')?.textContent).toBe(NO_VISIBLE_DIFFERENCE);
      expect(section.querySelector('.history-change-list')).toBeNull();
    });

    it('unavailable versions and unknown current data have no toggle', () => {
      const now = new Date(2026, 11, 22, 12, 0, 0);

      const same = renderVersion(now, new Map(CURRENT), 'same');
      expect(notNull(same.querySelector('.history-item-toggle') as HTMLButtonElement | null).hidden).toBe(true);
      expect(notNull(same.querySelector('.history-changes') as HTMLUListElement | null).hidden).toBe(true);

      const unknown = renderVersion(now, VERSION_DATA, 'available', null);
      expect(notNull(unknown.querySelector('.history-item-toggle') as HTMLButtonElement | null).hidden).toBe(true);

      view.render([{ tier: firstTier, snapshot: null, availability: 'missing' }], now, CURRENT);
      const missing = notNull(dialog.querySelector('.history-item') as HTMLLIElement | null);
      expect(notNull(missing.querySelector('.history-item-toggle') as HTMLButtonElement | null).hidden).toBe(true);
    });

    it('the expanded state survives a re-render: the toggle and the list are the same elements, the content is rebuilt', () => {
      const now = new Date(2026, 11, 22, 12, 0, 0);
      const item = renderVersion(now, VERSION_DATA);
      const toggle = notNull(item.querySelector('.history-item-toggle') as HTMLButtonElement | null);
      const changes = notNull(item.querySelector('.history-changes') as HTMLUListElement | null);
      toggle.click();

      const later = new Date(2026, 11, 22, 12, 30, 0);
      const nextData = new Map(VERSION_DATA).set('shopping-list', '[]');
      const rerendered = renderVersion(later, nextData);

      expect(rerendered).toBe(item);
      expect(item.querySelector('.history-item-toggle')).toBe(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(item.querySelector('.history-changes')).toBe(changes);
      expect(changes.hidden).toBe(false);
      // Теперь исчезнут и молоко, и огурцы
      expect(item.querySelector('.history-item-toggle-count')?.textContent).toBe('3');
      expect(changes.querySelectorAll('.history-change').length).toBe(3);
    });

    it('a version that became unavailable loses its preview, an expanded one included', () => {
      const now = new Date(2026, 11, 22, 12, 0, 0);
      const item = renderVersion(now, VERSION_DATA);
      const toggle = notNull(item.querySelector('.history-item-toggle') as HTMLButtonElement | null);
      const changes = notNull(item.querySelector('.history-changes') as HTMLUListElement | null);
      toggle.click();

      renderVersion(now, new Map(CURRENT), 'same');

      expect(item.querySelector('.history-item-toggle')).toBe(toggle);
      expect(toggle.hidden).toBe(true);
      expect(changes.hidden).toBe(true);
      expect(changes.children.length).toBe(0);
    });

    it('clicking the toggle neither closes the window nor restores anything', () => {
      const now = new Date(2026, 11, 22, 12, 0, 0);
      const item = renderVersion(now, VERSION_DATA);
      const listener = vi.fn();
      view.onRestore(listener);
      view.open();

      notNull(item.querySelector('.history-item-toggle') as HTMLButtonElement | null).click();

      expect(view.isOpen()).toBe(true);
      expect(listener).not.toHaveBeenCalled();
    });
  });
});
