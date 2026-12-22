/**
 * Всплывающий блок под кнопкой: кнопка открывает и закрывает его нажатием, клик мимо блока
 * и клавиша Esc закрывают его. Кнопка сообщает состояние атрибутом aria-expanded,
 * блок в разметке скрыт атрибутом hidden. Пока блок закрыт, страница не слушает клики и клавиши.
 */

/** Всплывающий блок, которым управляет кнопка. */
export interface Popup {
  /** Показывает блок; уже открытый остаётся открытым. */
  show(): void;
  /** Прячет блок; уже скрытый остаётся скрытым. */
  hide(): void;
}

/** Элементы всплывающего блока — из разметки страницы. */
export interface PopupElements {
  /** Кнопка, которая открывает и закрывает блок. */
  readonly anchor: HTMLElement;
  /** Сам блок. */
  readonly popup: HTMLElement;
}

export interface PopupOptions {
  /** Может ли блок открыться в ответ на нажатие кнопки; без проверки — может всегда. */
  readonly canOpen?: () => boolean;
}

/** Создаёт всплывающий блок по элементам страницы. */
export function createPopup(elements: PopupElements, options: PopupOptions = {}): Popup {
  const { anchor, popup } = elements;
  let open = false;

  /** Клик мимо блока и его кнопки закрывает блок. */
  function onDocumentClick(event: Event): void {
    const target = event.target;
    if (target instanceof Node && !popup.contains(target) && !anchor.contains(target)) {
      hide();
    }
  }

  /** Esc закрывает блок. */
  function onDocumentKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      hide();
    }
  }

  function show(): void {
    if (open) {
      return;
    }
    open = true;
    popup.hidden = false;
    anchor.setAttribute('aria-expanded', 'true');
    document.addEventListener('click', onDocumentClick);
    document.addEventListener('keydown', onDocumentKeydown);
  }

  function hide(): void {
    if (!open) {
      return;
    }
    open = false;
    popup.hidden = true;
    anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', onDocumentClick);
    document.removeEventListener('keydown', onDocumentKeydown);
    // Фокус был внутри блока — например, на его кнопке, — и возвращается той, что блок открыла.
    if (popup.contains(document.activeElement)) {
      anchor.focus();
    }
  }

  anchor.addEventListener('click', () => {
    if (open) {
      hide();
    } else if (options.canOpen?.() ?? true) {
      show();
    }
  });

  return { show, hide };
}
