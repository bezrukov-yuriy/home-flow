/**
 * Отмена разрушающего действия: одна ячейка и тост с кнопкой «Отменить».
 *
 * Приложение перед разрушающим изменением снимает снимок состояния и после действия
 * вызывает push с текстом тоста и функцией восстановления. Восстановление идёт тем же
 * путём, что и действие пользователя: запись в наблюдаемое хранилище и отрисовка.
 *
 * Ячейка одна: новое действие заменяет прежнее — отменить можно только последнее.
 * Тост живёт UNDO_DURATION_MS, затем ячейка очищается: поздняя отмена ничего не делает.
 * Отметка «выполнено» отменяется повторным кликом и в ячейку не попадает.
 */
import type { Ticker } from '../services/ticker';
import type { ToastView } from '../ui/toastView';

/** Разрушающее действие, которое можно отменить. */
export interface UndoEntry {
  /** Текст тоста — что сделано («Все задачи удалены», «Удалена задача: Купить хлеб»). */
  readonly label: string;
  /** Возвращает прежнее состояние: записывает его в хранилище и перерисовывает список. */
  readonly restore: () => void;
}

/** Отмена последнего разрушающего действия. */
export interface Undo {
  /** Запоминает действие и показывает тост «<текст> — Отменить»; новое действие заменяет прежнее. */
  push(entry: UndoEntry): void;
  /** Возвращает прежнее состояние. false — отменять нечего: ячейка пуста или срок вышел. */
  undo(): boolean;
  /** Забывает действие и прячет тост. */
  clear(): void;
  /** Есть ли что отменять. */
  canUndo(): boolean;
}

/** Зависимости для создания отмены. */
export interface UndoDependencies {
  /** Сбрасывает ячейку, когда срок тоста выходит. */
  readonly ticker: Ticker;
}

/** Сколько действует отмена — столько же живёт тост. */
export const UNDO_DURATION_MS = 7000;

/** Подпись кнопки действия в тосте отмены. */
export const UNDO_ACTION_LABEL = 'Отменить';

/** То, что нужно от представления тостов. */
export type UndoToast = Pick<ToastView, 'show' | 'hide'>;

/** Создаёт отмену последнего разрушающего действия. */
export function createUndo(toast: UndoToast, deps: UndoDependencies): Undo {
  let entry: UndoEntry | null = null;

  function undo(): boolean {
    const current = entry;
    if (current === null) {
      return false;
    }
    entry = null;
    deps.ticker.cancel();
    current.restore();
    return true;
  }

  return {
    push(next) {
      entry = next;
      // Срок тоста вышел — отменять больше нечего.
      deps.ticker.cancel();
      deps.ticker.schedule(() => {
        entry = null;
      }, UNDO_DURATION_MS);
      toast.show({
        text: next.label,
        actionLabel: UNDO_ACTION_LABEL,
        // Кнопка прежнего тоста больше не на экране, но её колбэк мог остаться у представления:
        // отменяется только то действие, которое сейчас в ячейке.
        onAction: () => {
          if (entry === next) {
            undo();
          }
        },
        durationMs: UNDO_DURATION_MS,
      });
    },

    undo,

    clear() {
      entry = null;
      deps.ticker.cancel();
      toast.hide();
    },

    canUndo() {
      return entry !== null;
    },
  };
}
