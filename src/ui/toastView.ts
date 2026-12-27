/**
 * Тосты: короткие сообщения внизу экрана — о начале события расписания, о результате
 * действия с кнопкой «Отменить». Область #toasts (role="status", aria-live="polite")
 * лежит в разметке страницы вне <main>; в ней один тост: новое сообщение заменяет прежнее.
 * Тост не забирает фокус; кнопка действия доступна по Tab. Таймер — через Ticker.
 */
import type { Ticker } from '../services/ticker';

/** Сколько тост остаётся на экране, если сообщение не задаёт свой срок. */
export const TOAST_DURATION_MS = 5000;

/** Сообщение тоста. */
export interface ToastMessage {
  readonly text: string;
  /** Подпись кнопки действия (например, «Отменить»); без неё кнопки нет. */
  readonly actionLabel?: string;
  /** Вызывается по клику на кнопку действия; тост скрывается. */
  readonly onAction?: () => void;
  /** Сколько показывать тост, мс; по умолчанию TOAST_DURATION_MS. */
  readonly durationMs?: number;
}

/** Представление тостов. */
export interface ToastView {
  /** Показывает тост: новое сообщение заменяет прежнее, таймер запускается заново. */
  show(message: ToastMessage): void;
  /** Прячет тост и отменяет таймер; скрытый остаётся скрытым. */
  hide(): void;
  /** Показан ли тост. */
  isVisible(): boolean;
}

/** Зависимости для создания представления тостов. */
export interface ToastViewDependencies {
  readonly ticker: Ticker;
}

/** Создаёт представление тостов в области region. */
export function createToastView(region: HTMLElement, deps: ToastViewDependencies): ToastView {
  const doc = region.ownerDocument;
  let visible = false;
  let onAction: (() => void) | null = null;

  const text = doc.createElement('span');
  text.className = 'toast-text';

  const action = doc.createElement('button');
  action.type = 'button';
  action.className = 'toast-action';

  const toast = doc.createElement('div');
  toast.className = 'toast';
  toast.hidden = true;
  toast.append(text, action);
  region.replaceChildren(toast);

  function hide(): void {
    visible = false;
    onAction = null;
    deps.ticker.cancel();
    toast.hidden = true;
  }

  action.addEventListener('click', () => {
    // Действие выполняется уже скрытого тоста: колбэк может показать новое сообщение.
    const run = onAction;
    hide();
    if (run !== null) {
      run();
    }
  });

  return {
    show(message) {
      text.textContent = message.text;
      const hasAction = message.actionLabel !== undefined && message.actionLabel !== '';
      action.textContent = hasAction ? (message.actionLabel ?? '') : '';
      action.hidden = !hasAction;
      onAction = hasAction ? (message.onAction ?? null) : null;
      visible = true;
      toast.hidden = false;
      deps.ticker.cancel();
      deps.ticker.schedule(hide, message.durationMs ?? TOAST_DURATION_MS);
    },

    hide,

    isVisible() {
      return visible;
    },
  };
}
