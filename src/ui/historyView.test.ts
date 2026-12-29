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
import { overviewSections } from '../domain/dataOverview';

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

    view.render(snapshots, now);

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

  view.render(versions, now);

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

    view.render(versions, now);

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

    view.render(versions, now);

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

    view.render(versions, now);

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

    view.render(versions1, now);
    const firstItem = dialog.querySelector('.history-item');

    const snapshot2 = makeSnapshot(now.getTime() - 3_700_000);
    const versions2 = [
      {
        tier: firstTier,
        snapshot: snapshot2,
        availability: 'available' as const,
      },
    ];

    view.render(versions2, now);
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

    view.render(versionsAvailable, now);
    let item = dialog.querySelector('.history-item') as HTMLLIElement;
    expect(item.querySelector('.history-item-button')).not.toBeNull();

    const versionsUnavailable = [
      {
        tier: firstTier,
        snapshot,
        availability: 'same' as const,
      },
    ];

    view.render(versionsUnavailable, now);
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

    view.render([version], now);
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
    view.render([{ tier: firstTier, snapshot: first, availability: 'available' }], now);
    const button = dialog.querySelector('.history-item-button') as HTMLButtonElement;
    const listener = vi.fn<(version: import('../domain/dataHistory').HistoryVersion) => void>();
    view.onRestore(listener);

    view.render([{ tier: firstTier, snapshot: second, availability: 'available' }], now);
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

    view.render(versionsAvailable, now);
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

    view.render(versionsUnavailable, now);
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

    view.render(versions, now);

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

    view.render(versions, now);

    const items = [...dialog.querySelectorAll('.history-item')] as HTMLLIElement[];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      expect(item?.dataset['tier']).toBe(HISTORY_TIERS[i]?.id);
      expect(item?.dataset['availability']).toBe(versions[i]?.availability);
    }
  });
});
