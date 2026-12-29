/**
 * Счётчик на кнопке вкладки — кружок с числом в правом верхнем углу (`span.tab-badge`):
 * сколько невыполненных задач на вкладке «Задачи». Уровень подсветки задаёт `openCountLevel`
 * (`domain/todo.ts`): жёлтый (`data-level="warn"`), когда задач больше TODO_BADGE_WARN_COUNT,
 * красный (`data-level="alert"`) — когда больше TODO_BADGE_ALERT_COUNT; иначе — цветом акцента.
 * Ноль скрывает счётчик. Для программ чтения с экраном счётчик скрыт — имя вкладки не меняется.
 */
import type { AttentionLevel } from '../domain/todo';
import { openCountLevel } from '../domain/todo';

/** Счётчик на кнопке вкладки. */
export interface TabBadge {
  /** Показывает число невыполненных задач; ноль и отрицательное число скрывают счётчик. */
  set(count: number): void;
}

/** Элементы счётчика. */
interface BadgeNodes {
  readonly element: HTMLSpanElement;
  readonly text: Text;
}

/** Создаёт счётчик на кнопке вкладки; элемент появляется в кнопке при первом ненулевом числе. */
export function createTabBadge(button: HTMLButtonElement): TabBadge {
  const doc = button.ownerDocument;
  let nodes: BadgeNodes | null = null;
  let level: AttentionLevel | null = null;

  function set(count: number): void {
    if (count <= 0) {
      if (nodes !== null) {
        nodes.element.hidden = true;
      }
      return;
    }

    if (nodes === null) {
      const element = doc.createElement('span');
      element.className = 'tab-badge';
      element.setAttribute('aria-hidden', 'true');
      const text = doc.createTextNode('');
      element.append(text);
      button.append(element);
      nodes = { element, text };
    }
    nodes.element.hidden = false;

    const next = openCountLevel(count);
    if (next !== level) {
      level = next;
      if (next === 'normal') {
        nodes.element.removeAttribute('data-level');
      }
      else {
        nodes.element.setAttribute('data-level', next);
      }
    }

    const value = String(count);
    if (nodes.text.data !== value) {
      nodes.text.data = value;
    }
  }

  return { set };
}
