/**
 * Проверяет, что клик по списку должен переключить отметку строки — задачи или продукта.
 *
 * Не переключают клик, который завершает выделение текста внутри списка,
 * и повторные клики двойного или тройного щелчка: после первого клика строка
 * переезжает на новое место, и следующий попадает уже на другую строку.
 */
export function isToggleClick(event: Event, list: HTMLElement): boolean {
  if (event instanceof UIEvent && event.detail > 1) {
    return false;
  }

  const selection = list.ownerDocument.getSelection();
  if (selection === null || selection.isCollapsed || selection.anchorNode === null) {
    return true;
  }
  return !list.contains(selection.anchorNode);
}
