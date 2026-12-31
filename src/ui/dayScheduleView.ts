import type { ParseIssue, Timeline } from '../domain/types';
import type { PastEvent } from '../domain/timeline';
import { formatTime } from '../domain/schedule';
import { formatRemaining, splitRemaining } from '../domain/format';
import { nextIntervalProgress } from '../domain/timeline';
import { renderIssueList } from './issueList';

/** Элементы DOM для представления расписания. */
export interface DayScheduleViewElements {
  list: HTMLElement;
  issues: HTMLElement;
  storageWarning: HTMLElement;
  /**
   * Сообщение пустого списка («На сегодня событий нет») — сосед списка, не его ребёнок:
   * показывается, когда до конца суток не осталось событий. Без него список просто пуст.
   */
  emptyState?: HTMLElement;
  /**
   * Свёрнутый блок «Прошедшие сегодня · N» (секция, кнопка-заголовок и список): события,
   * время которых сегодня прошло. Без этих элементов прошедшие события не показываются.
   */
  pastSection?: HTMLElement;
  pastToggle?: HTMLButtonElement;
  pastList?: HTMLElement;
}

/** Представление расписания дня. */
export interface DayScheduleView {
  /**
   * Полностью обновляет список карточек и блок проблемных строк.
   * Когда событий нет, показывает сообщение пустого списка (если оно передано).
   * Прошедшие события (past) показываются свёрнутым блоком «Прошедшие сегодня · N» —
   * если он передан; без него — не показываются.
   */
  render(timeline: Timeline, issues: readonly ParseIssue[], past?: readonly PastEvent[]): void;
  /** Показывает или прячет предупреждение, что расписание не сохраняется. */
  setStorageWarning(visible: boolean): void;
}

/** Создаёт представление расписания дня из элементов DOM. */
export function createDayScheduleView(
  elements: DayScheduleViewElements,
): DayScheduleView {
  const { list, issues, storageWarning, emptyState, pastSection, pastToggle, pastList } = elements;
  const doc = list.ownerDocument;
  const seen = new Map<string, HTMLLIElement>();
  const pastSeen = new Map<string, HTMLLIElement>();
  /** Развёрнут ли блок прошедших событий: состояние живёт в представлении и переживает перерисовки. */
  let pastExpanded = false;

  /** Прячет или показывает прошедшие события по состоянию блока; стрелка разворачивается CSS по aria-expanded. */
  function applyPastExpanded(): void {
    if (pastToggle === undefined || pastList === undefined) {
      return;
    }
    pastList.hidden = !pastExpanded;
    pastToggle.setAttribute('aria-expanded', pastExpanded ? 'true' : 'false');
  }

  if (pastToggle !== undefined) {
    // Повторный клик двойного щелчка блок не сворачивает обратно.
    pastToggle.addEventListener('click', (event) => {
      if (event instanceof UIEvent && event.detail > 1) {
        return;
      }
      pastExpanded = !pastExpanded;
      applyPastExpanded();
    });
  }

  /** Рисует прошедшие события — приглушёнными строками без отсчёта — и обновляет счётчик блока. */
  function renderPast(past: readonly PastEvent[]): void {
    if (pastSection === undefined || pastToggle === undefined || pastList === undefined) {
      return;
    }
    const newIds = new Set<string>();
    const ordered: HTMLLIElement[] = [];

    for (const entry of past) {
      const id = entry.event.id;
      newIds.add(id);

      let li = pastSeen.get(id);
      if (li === undefined) {
        li = doc.createElement('li');
        li.className = 'event past';
        const left = doc.createElement('div');
        left.className = 'event-left';
        const time = doc.createElement('span');
        time.className = 'event-time';
        const emoji = doc.createElement('span');
        emoji.className = 'event-emoji';
        const label = doc.createElement('span');
        label.className = 'event-label';
        left.append(time, emoji, label);
        li.append(left);
        pastSeen.set(id, li);
      }

      const time = li.querySelector('.event-time');
      if (time !== null) {
        time.textContent = formatTime(entry.event.time);
      }
      const emoji = li.querySelector<HTMLElement>('.event-emoji');
      if (emoji !== null) {
        emoji.textContent = entry.event.emoji;
        emoji.hidden = entry.event.emoji === '';
      }
      const label = li.querySelector('.event-label');
      if (label !== null) {
        label.textContent = entry.event.label;
      }
      ordered.push(li);
    }

    for (const [id, li] of pastSeen) {
      if (!newIds.has(id)) {
        li.remove();
        pastSeen.delete(id);
      }
    }

    pastList.append(...ordered);
    pastSection.hidden = past.length === 0;
    const count = pastToggle.querySelector('.events-past-count');
    if (count !== null) {
      count.textContent = `· ${past.length}`;
    }
    applyPastExpanded();
  }

  /**
   * Рисует отсчёт ближайшего события тремя частями: «через» и «мин» мелко, число крупно
   * (циферблат в CSS). «сейчас» — одним словом. Пробелы между частями оставляют тот же текст,
   * что дал formatRemaining.
   */
  function renderRemaining(remaining: Element, text: string): void {
    const parts = splitRemaining(text);
    if (parts === null) {
      remaining.textContent = text;
      return;
    }
    const lead = doc.createElement('span');
    lead.className = 'event-remaining-lead';
    lead.textContent = parts.lead;
    const value = doc.createElement('span');
    // С часами значение длиннее («1ч 5») — класс уменьшает его, чтобы оно поместилось в диске
    value.className = parts.value.length > 2 ? 'event-remaining-value event-remaining-value-long' : 'event-remaining-value';
    value.textContent = parts.value;
    const unit = doc.createElement('span');
    unit.className = 'event-remaining-unit';
    unit.textContent = parts.unit;
    remaining.replaceChildren(lead, doc.createTextNode(' '), value, doc.createTextNode(' '), unit);
  }

  /**
   * Рисует карточки будущих событий. previous — самое недавнее прошедшее событие дня
   * (или undefined): от него до ближайшего считается пройденная доля интервала.
   */
  function renderCards(timeline: Timeline, previous: PastEvent | undefined): void {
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
        // Пройденная доля интервала до события — кольцо-циферблат рисует CSS по --progress.
        li.style.setProperty('--progress', nextIntervalProgress(entry, previous).toFixed(4));
      } else {
        li.classList.remove('next');
        li.removeAttribute('aria-current');
        li.style.removeProperty('--progress');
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
        renderRemaining(remaining, formatRemaining(entry.remainingMs));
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
    render(timeline, issuesList, past = []) {
      renderCards(timeline, past[0]);
      if (emptyState !== undefined) {
        emptyState.hidden = timeline.entries.length > 0;
      }
      renderPast(past);
      renderIssueList(issues, issuesList);
    },
    setStorageWarning(visible) {
      storageWarning.hidden = !visible;
    },
  };
}
