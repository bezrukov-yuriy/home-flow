import { afterEach, describe, expect, it } from 'vitest';
import type { DayScheduleViewElements } from './dayScheduleView';
import { createDayScheduleView } from './dayScheduleView';
import { buildTimeline } from '../domain/timeline';
import { parseSchedule } from '../domain/schedule';
import { formatTime } from '../domain/schedule';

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
