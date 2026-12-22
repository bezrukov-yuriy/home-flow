import type { ParseIssue, Timeline } from '../domain/types';
import { formatTime } from '../domain/schedule';
import { formatRemaining } from '../domain/format';
import { renderIssueList } from './issueList';

/** Элементы DOM для представления расписания. */
export interface DayScheduleViewElements {
  list: HTMLElement;
  issues: HTMLElement;
  storageWarning: HTMLElement;
}

/** Представление расписания дня. */
export interface DayScheduleView {
  /** Полностью обновляет список карточек и блок проблемных строк. */
  render(timeline: Timeline, issues: readonly ParseIssue[]): void;
  /** Показывает или прячет предупреждение, что расписание не сохраняется. */
  setStorageWarning(visible: boolean): void;
}

/** Создаёт представление расписания дня из элементов DOM. */
export function createDayScheduleView(
  elements: DayScheduleViewElements,
): DayScheduleView {
  const { list, issues, storageWarning } = elements;
  const doc = list.ownerDocument;
  const seen = new Map<string, HTMLLIElement>();

  function renderCards(timeline: Timeline) {
    const newIds = new Set<string>();
    const ordered: HTMLLIElement[] = [];

    for (const entry of timeline.entries) {
      const id = entry.event.id;
      newIds.add(id);

      let li: HTMLLIElement;
      const existing = seen.get(id);
      if (existing !== undefined) {
        li = existing;
      } else {
        li = doc.createElement('li');
        li.className = 'event';
        seen.set(id, li);
      }

      if (entry.isNext) {
        li.classList.add('next');
        li.setAttribute('aria-current', 'true');
      } else {
        li.classList.remove('next');
        li.removeAttribute('aria-current');
      }

      ordered.push(li);

      let left = li.querySelector('.event-left');
      if (left === null) {
        left = doc.createElement('div');
        left.className = 'event-left';
        li.append(left);
      }

      let timeSpan = left.querySelector('.event-time');
      if (timeSpan === null) {
        timeSpan = doc.createElement('span');
        timeSpan.className = 'event-time';
        left.append(timeSpan);
      }
      timeSpan.textContent = formatTime(entry.event.time);

      let emojiSpan: HTMLSpanElement | null = left.querySelector('.event-emoji');
      if (emojiSpan === null) {
        emojiSpan = doc.createElement('span');
        emojiSpan.className = 'event-emoji';
        left.append(emojiSpan);
      }
      emojiSpan.textContent = entry.event.emoji;
      // Без метки в строке (например, «09:00 встать») значка нет: элемент скрыт,
      // чтобы не оставлять лишний отступ между временем и названием.
      emojiSpan.hidden = entry.event.emoji === '';

      let labelSpan = left.querySelector('.event-label');
      if (labelSpan === null) {
        labelSpan = doc.createElement('span');
        labelSpan.className = 'event-label';
        left.append(labelSpan);
      }
      labelSpan.textContent = entry.event.label;

      let remaining = li.querySelector('.event-remaining');
      if (remaining === null) {
        remaining = doc.createElement('span');
        remaining.className = 'event-remaining';
        li.append(remaining);
      }
      if (entry.isNext) {
        remaining.textContent = formatRemaining(entry.remainingMs);
      } else {
        remaining.textContent = '';
      }
    }

    for (const [id, li] of seen) {
      if (!newIds.has(id)) {
        li.remove();
        seen.delete(id);
      }
    }

    list.append(...ordered);
  }

  return {
    render(timeline, issuesList) {
      renderCards(timeline);
      renderIssueList(issues, issuesList);
    },
    setStorageWarning(visible) {
      storageWarning.hidden = !visible;
    },
  };
}
