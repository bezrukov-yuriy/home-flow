import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import type { DayScheduleView, DayScheduleViewElements } from './dayScheduleView';
import { createDayScheduleView } from './dayScheduleView';
import { buildTimeline, nextIntervalProgress, splitTimeline } from '../domain/timeline';
import type { TimelineEntry } from '../domain/types';
import { parseSchedule } from '../domain/schedule';
import { formatTime } from '../domain/schedule';
import { formatRemaining } from '../domain/format';

function makeElements(): DayScheduleViewElements {
  const list = document.createElement('ol');
  list.id = 'events';
  const issues = document.createElement('div');
  issues.id = 'issues';
  const storageWarning = document.createElement('p');
  storageWarning.id = 'storage-warning';
  return { list, issues, storageWarning };
}

/** 08:00: события всех фикстур ещё не прошли и попадают в список. */
const FIXTURE_DATE = new Date(2026, 11, 15, 8, 0, 0);

describe('createDayScheduleView', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('renders one li.event per entry in order with expected classes and texts', () => {
    const elements = makeElements();
    const view = createDayScheduleView(elements);
    const timeline = buildTimeline(parseSchedule('🌅 09:00 встать\n🍽 13:00 обед').events, FIXTURE_DATE);

    view.render(timeline, []);

    expect(elements.list.children.length).toBe(2);

    const first = elements.list.children[0] as HTMLElement;
    expect(first.className).toBe('event next');
    expect(first.getAttribute('aria-current')).toBe('true');
    expect(first.querySelector('.event-time')?.textContent).toBe(formatTime(timeline.entries[0]!.event.time));
    expect(first.querySelector('.event-emoji')?.textContent).toBe(timeline.entries[0]!.event.emoji);
    expect(first.querySelector('.event-label')?.textContent).toBe(timeline.entries[0]!.event.label);
    const firstRemaining = first.querySelector('.event-remaining');
    expect(firstRemaining?.textContent).toBeTruthy();
    expect(firstRemaining?.textContent).not.toBe('');

    const second = elements.list.children[1] as HTMLElement;
    expect(second.className).toBe('event');
    expect(second.getAttribute('aria-current')).toBeNull();
    expect(second.querySelector('.event-remaining')?.textContent).toBe('');
  });

  it('next card: the countdown is lead, value and unit — the same text formatRemaining gives', () => {
    const elements = makeElements();
    const view = createDayScheduleView(elements);
    const timeline = buildTimeline(parseSchedule('🌅 09:00 встать\n🍽 13:00 обед').events, new Date(2026, 11, 15, 12, 38, 0));

    view.render(timeline, []);

    const remaining = elements.list.querySelector('.event.next .event-remaining');
    expect(remaining?.querySelector('.event-remaining-lead')?.textContent).toBe('через');
    const value = remaining?.querySelector('.event-remaining-value');
    expect(value?.textContent).toBe('22');
    expect(value?.className).toBe('event-remaining-value');
    expect(remaining?.querySelector('.event-remaining-unit')?.textContent).toBe('мин');
    expect(remaining?.textContent).toBe(formatRemaining((timeline.entries[0] as TimelineEntry).remainingMs));
    expect(remaining?.textContent).toBe('через 22 мин');
  });

  it('next card: hours and minutes stay together in the value', () => {
    const elements = makeElements();
    const view = createDayScheduleView(elements);
    const timeline = buildTimeline(parseSchedule('🍽 13:00 обед').events, new Date(2026, 11, 15, 10, 23, 0));

    view.render(timeline, []);

    const remaining = elements.list.querySelector('.event.next .event-remaining');
    const value = remaining?.querySelector('.event-remaining-value');
    expect(value?.textContent).toBe('2ч 37');
    expect(value?.className).toBe('event-remaining-value event-remaining-value-long');
    expect(remaining?.querySelector('.event-remaining-unit')?.textContent).toBe('мин');
    expect(remaining?.textContent).toBe('через 2ч 37 мин');
  });

  it('next card: "сейчас" is one word without parts', () => {
    const elements = makeElements();
    const view = createDayScheduleView(elements);
    const timeline = buildTimeline(parseSchedule('🍽 13:00 обед').events, new Date(2026, 11, 15, 12, 59, 30));

    view.render(timeline, []);

    const remaining = elements.list.querySelector('.event.next .event-remaining');
    expect(remaining?.textContent).toBe('сейчас');
    expect(remaining?.children.length).toBe(0);
  });

  it('next card carries the passed share of the interval as --progress; other cards carry none', () => {
    const elements = makeElements();
    const view = createDayScheduleView(elements);
    const events = parseSchedule('🌅 09:00 встать\n🍽 13:00 обед\n🌙 21:00 спать').events;
    const split = splitTimeline(events, new Date(2026, 11, 15, 11, 0, 0));

    view.render(split.upcoming, [], split.past);

    const next = elements.list.children[0] as HTMLElement;
    const later = elements.list.children[1] as HTMLElement;
    expect(next.className).toBe('event next');
    expect(next.style.getPropertyValue('--progress')).toBe('0.5000');
    expect(next.style.getPropertyValue('--progress'))
      .toBe(nextIntervalProgress(split.upcoming.entries[0] as TimelineEntry, split.past[0]).toFixed(4));
    expect(later.style.getPropertyValue('--progress')).toBe('');
  });

  it('without a previous event the interval starts at midnight: 06:30 → 13:00 is one half', () => {
    const elements = makeElements();
    const view = createDayScheduleView(elements);
    const split = splitTimeline(parseSchedule('🍽 13:00 обед').events, new Date(2026, 11, 15, 6, 30, 0));

    view.render(split.upcoming, [], split.past);

    const next = elements.list.children[0] as HTMLElement;
    expect(next.style.getPropertyValue('--progress')).toBe('0.5000');
  });

  it('the progress leaves the card that stopped being next', () => {
    const elements = makeElements();
    const view = createDayScheduleView(elements);
    const events = parseSchedule('🌅 09:00 встать\n🍽 13:00 обед').events;

    view.render(splitTimeline(events, FIXTURE_DATE).upcoming, [], splitTimeline(events, FIXTURE_DATE).past);
    expect((elements.list.children[0] as HTMLElement).style.getPropertyValue('--progress')).not.toBe('');

    const later = splitTimeline(events, new Date(2026, 11, 15, 9, 30, 0));
    view.render(later.upcoming, [], later.past);

    expect(elements.list.children.length).toBe(1);
    const only = elements.list.children[0] as HTMLElement;
    expect(only.className).toBe('event next');
    expect(only.style.getPropertyValue('--progress')).toBe((30 / 240).toFixed(4));
  });

  it('reuses the same li element for the same event id across two renders', () => {
    const elements = makeElements();
    const view = createDayScheduleView(elements);
    const text = '🌅 09:00 встать\n🍽 13:00 обед';
    const timeline1 = buildTimeline(parseSchedule(text).events, FIXTURE_DATE);
    view.render(timeline1, []);

    const firstLi = elements.list.children[0] as HTMLElement;

    const timeline2 = buildTimeline(parseSchedule(text).events, FIXTURE_DATE);
    view.render(timeline2, []);

    expect(elements.list.children[0]).toBe(firstLi);
  });

  it('reorders DOM nodes to the new order', () => {
    const elements = makeElements();
    const view = createDayScheduleView(elements);
    const text = '🌅 09:00 встать\n🍽 13:00 обед';
    const timeline1 = buildTimeline(parseSchedule(text).events, FIXTURE_DATE);
    view.render(timeline1, []);

    const reversed = [...timeline1.entries].reverse();
    const reversedEvents = reversed.map((e) => e.event);
    const timeline2 = buildTimeline(reversedEvents, FIXTURE_DATE);
    view.render(timeline2, []);

    const nextEl = elements.list.querySelector('[aria-current="true"]');
    expect(nextEl).not.toBeNull();
    expect(elements.list.children[0]).toBe(nextEl);
  });

  it('removes li of events that disappeared; empty timeline → list empty', () => {
    const elements = makeElements();
    const view = createDayScheduleView(elements);
    const text = '🌅 09:00 встать\n🍽 13:00 обед';
    const timeline1 = buildTimeline(parseSchedule(text).events, FIXTURE_DATE);
    view.render(timeline1, []);
    expect(elements.list.children.length).toBe(2);

    const single = buildTimeline(parseSchedule('🌅 09:00 встать').events, FIXTURE_DATE);
    view.render(single, []);
    expect(elements.list.children.length).toBe(1);

    view.render({ entries: [], next: null }, []);
    expect(elements.list.children.length).toBe(0);
  });

  it('events that already passed today are not rendered', () => {
    const elements = makeElements();
    const view = createDayScheduleView(elements);
    const events = parseSchedule('🌅 09:00 встать\n🍽 13:00 обед').events;
    const timeline = buildTimeline(events, new Date(2026, 11, 15, 12, 0, 0));

    view.render(timeline, []);

    expect(elements.list.children.length).toBe(1);

    const only = elements.list.children[0] as HTMLElement;
    expect(only.className).toBe('event next');
    expect(only.querySelector('.event-label')?.textContent).toBe('обед');
  });

  it('when the last event passes, its card is removed', () => {
    const elements = makeElements();
    const view = createDayScheduleView(elements);
    const events = parseSchedule('🍽 13:00 обед\n🌙 21:00 спать').events;

    view.render(buildTimeline(events, FIXTURE_DATE), []);
    expect(elements.list.children.length).toBe(2);

    view.render(buildTimeline(events, new Date(2026, 11, 15, 21, 30, 0)), []);
    expect(elements.list.children.length).toBe(0);
  });

  it('an event without a label token shows no emoji: the span is hidden until the token appears', () => {
    const elements = makeElements();
    const view = createDayScheduleView(elements);

    const withoutToken = parseSchedule('09:00 встать');
    view.render(buildTimeline(withoutToken.events, FIXTURE_DATE), []);

    const emoji = elements.list.querySelector('.event-emoji') as HTMLElement;
    expect(emoji.textContent).toBe('');
    expect(emoji.hidden).toBe(true);

    const withToken = parseSchedule('🌅 09:00 встать');
    view.render(buildTimeline(withToken.events, FIXTURE_DATE), []);

    expect(elements.list.querySelector('.event-emoji')).toBe(emoji);
    expect(emoji.hidden).toBe(false);
    expect(emoji.textContent).toBe('🌅');
  });

  it('a label containing <b>жирный</b> is shown as literal text', () => {
    const elements = makeElements();
    const view = createDayScheduleView(elements);
    const text = '🌅 09:00 <b>жирный</b>';
    const result = parseSchedule(text);
    const timeline = buildTimeline(result.events, FIXTURE_DATE);
    view.render(timeline, result.issues);

    const li = elements.list.querySelector('.event') as HTMLElement;
    expect(li.querySelector('b')).toBeNull();
    expect(li.querySelector('.event-label')?.textContent).toBe('<b>жирный</b>');
  });

  it('issues: with two issues block is visible with correct title and items', () => {
    const elements = makeElements();
    const view = createDayScheduleView(elements);
    const text = 'bad line 1\nbad line 2\n🍽 13:00 обед';
    const result = parseSchedule(text);
    const timeline = buildTimeline(result.events, FIXTURE_DATE);
    view.render(timeline, result.issues);

    expect(elements.issues.hidden).toBe(false);
    const title = elements.issues.querySelector('.issues-title');
    expect(title?.textContent).toBe('Не распознано строк: 2');
    const items = elements.issues.querySelectorAll('.issues-list li');
    expect(items.length).toBe(2);
    const firstItem = items[0] as HTMLElement;
    const codeSpan = firstItem.querySelector('.issue-code');
    expect(firstItem.textContent).toContain('Строка 1:');
    expect(codeSpan?.textContent).toBe('«bad line 1»');
  });

  it('with one issue the title is "Не распознана 1 строка"', () => {
    const elements = makeElements();
    const view = createDayScheduleView(elements);
    const text = 'bad line\n🍽 13:00 обед';
    const result = parseSchedule(text);
    const timeline = buildTimeline(result.events, FIXTURE_DATE);
    view.render(timeline, result.issues);

    const title = elements.issues.querySelector('.issues-title');
    expect(title?.textContent).toBe('Не распознана 1 строка');
  });

  it('with no issues the block is hidden and has no children', () => {
    const elements = makeElements();
    const view = createDayScheduleView(elements);
    const text = '🌅 09:00 встать';
    const result = parseSchedule(text);
    const timeline = buildTimeline(result.events, FIXTURE_DATE);
    view.render(timeline, result.issues);

    expect(elements.issues.hidden).toBe(true);
    expect(elements.issues.children.length).toBe(0);
  });

  it('setStorageWarning(true) → hidden === false; setStorageWarning(false) → hidden === true', () => {
    const elements = makeElements();
    const view = createDayScheduleView(elements);
    view.setStorageWarning(true);
    expect(elements.storageWarning.hidden).toBe(false);
    view.setStorageWarning(false);
    expect(elements.storageWarning.hidden).toBe(true);
  });
});

describe('createDayScheduleView: empty state', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('shows the empty-state message when nothing is left for today and hides it with an event', () => {
    const elements = makeElements();
    const emptyState = document.createElement('p');
    emptyState.className = 'empty-state';
    emptyState.hidden = true;
    document.body.append(elements.list);
    elements.list.after(emptyState);
    const view = createDayScheduleView({ ...elements, emptyState });
    const events = parseSchedule('🌅 09:00 встать').events;

    // 13:00: событие прошло — до конца суток событий нет.
    view.render(buildTimeline(events, new Date(2026, 11, 15, 13)), []);
    expect(emptyState.hidden).toBe(false);
    expect(elements.list.children.length).toBe(0);
    expect(elements.list.nextElementSibling).toBe(emptyState);

    // 08:00: событие впереди.
    view.render(buildTimeline(events, FIXTURE_DATE), []);
    expect(emptyState.hidden).toBe(true);
    expect(elements.list.children.length).toBe(1);

    view.render(buildTimeline(events, new Date(2026, 11, 15, 13)), []);
    expect(emptyState.hidden).toBe(false);
  });

  it('works without the empty-state element: the list is simply empty', () => {
    const view = createDayScheduleView(makeElements());

    expect(() => view.render(buildTimeline([], FIXTURE_DATE), [])).not.toThrow();
    expect(document.querySelector('.empty-state')).toBeNull();
  });

  it('the page markup has an empty-state message next to every list', () => {
    // В happy-dom import.meta.url — не файловый адрес, путь берётся от корня проекта.
    const html = readFileSync('plan.html', 'utf8');

    for (const [listId, emptyId, text] of [
      ['events', 'events-empty', 'На сегодня событий нет'],
      ['todo-list', 'todo-empty', 'Задач нет'],
      ['daily-list', 'daily-empty', 'Ежедневных задач нет'],
      ['shopping-list', 'shopping-empty', 'Список пуст'],
    ] as const) {
      const pattern = new RegExp(`<([a-z]+) id="${listId}"[^>]*></\\1>\\s*<p id="${emptyId}" class="empty-state" hidden>${text}</p>`);
      expect(html, emptyId).toMatch(pattern);
    }
  });
});


describe('createDayScheduleView: past events block', () => {
  const events = parseSchedule('🌅 09:00 встать\n🍽 13:00 обед\n🌙 21:00 спать').events;
  /** 14:00: завтрак и обед прошли, остался сон. */
  const AFTERNOON = new Date(2026, 11, 15, 14, 0, 0);
  const MORNING = new Date(2026, 11, 15, 8, 0, 0);

  interface PastElements {
    readonly section: HTMLElement;
    readonly toggle: HTMLButtonElement;
    readonly list: HTMLElement;
    readonly count: HTMLElement;
  }

  function makePastElements(): PastElements {
    const section = document.createElement('section');
    section.id = 'events-past';
    section.hidden = true;
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.id = 'events-past-toggle';
    toggle.setAttribute('aria-expanded', 'false');
    const title = document.createElement('span');
    title.className = 'events-past-title';
    title.textContent = 'Прошедшие сегодня';
    const count = document.createElement('span');
    count.className = 'events-past-count';
    toggle.append(title, count);
    const list = document.createElement('ol');
    list.id = 'events-past-list';
    list.hidden = true;
    section.append(toggle, list);
    return { section, toggle, list, count };
  }

  function show(split = splitTimeline(events, AFTERNOON)): { view: DayScheduleView; past: PastElements } {
    const elements = makeElements();
    const past = makePastElements();
    document.body.append(elements.list, past.section);
    const view = createDayScheduleView({ ...elements, pastSection: past.section, pastToggle: past.toggle, pastList: past.list });
    view.render(split.upcoming, [], split.past);
    return { view, past };
  }

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('is hidden while nothing has passed today', () => {
    const { past } = show(splitTimeline(events, MORNING));

    expect(past.section.hidden).toBe(true);
    expect(past.list.children.length).toBe(0);
  });

  it('shows «Прошедшие сегодня · N» collapsed, with the past events inside — muted rows without a countdown', () => {
    const { past } = show();

    expect(past.section.hidden).toBe(false);
    expect(past.toggle.getAttribute('aria-expanded')).toBe('false');
    expect(past.count.textContent).toBe('· 2');
    expect(past.section.querySelector('.events-past-title')?.textContent).toBe('Прошедшие сегодня');
    expect(past.list.hidden).toBe(true);
    // От недавних к давним: обед — первый.
    expect(past.list.children.length).toBe(2);
    const first = past.list.children[0];
    expect(first?.className).toBe('event past');
    expect(first?.getAttribute('aria-current')).toBeNull();
    expect(first?.querySelector('.event-time')?.textContent).toBe('13:00');
    expect(first?.querySelector('.event-emoji')?.textContent).toBe('🍽');
    expect(first?.querySelector('.event-label')?.textContent).toBe('обед');
    expect(first?.querySelector('.event-remaining')).toBeNull();
    expect(past.list.children[1]?.querySelector('.event-label')?.textContent).toBe('встать');
  });

  it('the title expands the block and collapses it back; a repeated click of a double-click does not toggle', () => {
    const { past } = show();

    past.toggle.click();
    expect(past.list.hidden).toBe(false);
    expect(past.toggle.getAttribute('aria-expanded')).toBe('true');

    past.toggle.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
    expect(past.list.hidden).toBe(false);

    past.toggle.click();
    expect(past.list.hidden).toBe(true);
    expect(past.toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('an expanded block stays expanded across re-renders; the count follows the events', () => {
    const { view, past } = show();
    past.toggle.click();

    const evening = splitTimeline(events, new Date(2026, 11, 15, 21, 30, 0));
    view.render(evening.upcoming, [], evening.past);

    expect(past.list.hidden).toBe(false);
    expect(past.count.textContent).toBe('· 3');
    expect(past.list.children.length).toBe(3);
    expect(past.list.children[0]?.querySelector('.event-label')?.textContent).toBe('спать');
  });

  it('rows are reused between renders and dropped when the text changes', () => {
    const { view, past } = show();
    past.toggle.click();
    // Строки узнаются по номеру строки: «обед» — line-2, «встать» — line-1.
    const lunchRow = past.list.children[0];
    const wakeUpRow = past.list.children[1];

    // Строка «09:00 встать» удалена из текста: обед становится первой строкой — его занимает
    // бывшая строка line-1 (с новым текстом), а строка line-2 уходит.
    const edited = splitTimeline(parseSchedule('🍽 13:00 обед\n🌙 21:00 спать').events, AFTERNOON);
    view.render(edited.upcoming, [], edited.past);

    expect(past.list.children[0]).toBe(wakeUpRow);
    expect(past.list.children[0]?.querySelector('.event-label')?.textContent).toBe('обед');
    expect([...past.list.children]).not.toContain(lunchRow);
    expect(past.list.children.length).toBe(1);
    expect(past.count.textContent).toBe('· 1');
  });

  it('without the past elements the past events are simply not shown', () => {
    const elements = makeElements();
    const view = createDayScheduleView(elements);
    const split = splitTimeline(events, AFTERNOON);

    expect(() => view.render(split.upcoming, [], split.past)).not.toThrow();
    expect(elements.list.children.length).toBe(1);
    expect(document.querySelector('.event.past')).toBeNull();
  });

  it('the page markup has the block with the button, the count and the list', () => {
    // В happy-dom import.meta.url — не файловый адрес, путь берётся от корня проекта.
    const html = readFileSync('plan.html', 'utf8');

    expect(html).toMatch(/<section id="events-past" class="events-past" hidden>/);
    expect(html).toMatch(/<button\s+id="events-past-toggle"[\s\S]*?aria-expanded="false"\s+aria-controls="events-past-list"[\s\S]*?<span class="events-past-title">Прошедшие сегодня<\/span>/);
    expect(html).toMatch(/<ol id="events-past-list" class="events events-history" aria-label="Прошедшие события" hidden><\/ol>/);
  });
});
