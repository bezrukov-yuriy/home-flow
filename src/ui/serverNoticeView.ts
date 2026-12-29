/**
 * Извещение «сервер недоступен»: всплывающий блок вверху по центру.
 *
 * Гаснет сам через 10 с, кнопкой «Закрыть» или Esc. Фокус не забирает.
 * Повторный show перезапускает таймер и заменяет текст.
 */
import type { Ticker } from '../services/ticker';

/** Сколько извещение остаётся на экране, мс. */
export const SERVER_NOTICE_DURATION_MS = 10_000;

/** Элементы извещения «сервер недоступен». */
export interface ServerNoticeViewElements {
  readonly notice: HTMLElement;
  readonly text: HTMLElement;
  readonly closeButton: HTMLButtonElement;
}

/** Представление извещения «сервер недоступен». */
export interface ServerNoticeView {
  /** Показывает извещение с текстом. */
  show(message: string): void;
  /** Прячет извещение и отменяет таймер. */
  hide(): void;
  /** Показано ли извещение. */
  isVisible(): boolean;
}

/** Создаёт представление извещения «сервер недоступен». */
export function createServerNoticeView(elements: ServerNoticeViewElements, deps: { ticker: Ticker }): ServerNoticeView {
  const { notice, text, closeButton } = elements;
  let visible = false;
  let onDocumentKeydown: ((event: KeyboardEvent) => void) | null = null;

  function hide(): void {
    visible = false;
    deps.ticker.cancel();
    notice.hidden = true;
    if (onDocumentKeydown !== null) {
      document.removeEventListener('keydown', onDocumentKeydown);
      onDocumentKeydown = null;
    }
  }

  closeButton.addEventListener('click', () => {
    hide();
  });

  return {
    show(message) {
      text.textContent = message;
      notice.hidden = false;
      visible = true;
      deps.ticker.cancel();
      deps.ticker.schedule(hide, SERVER_NOTICE_DURATION_MS);
      // Esc скрывает извещение, только когда оно видно.
      if (onDocumentKeydown === null) {
        onDocumentKeydown = (event: KeyboardEvent): void => {
          if (event.key === 'Escape' && visible) {
            hide();
          }
        };
        document.addEventListener('keydown', onDocumentKeydown);
      }
    },

    hide,

    isVisible() {
      return visible;
    },
  };
}
