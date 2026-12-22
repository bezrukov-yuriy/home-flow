/** Одиночный отложенный вызов; новое расписание заменяет прежнее. */
export interface Ticker {
  /** Вызывает callback один раз через delayMs. Вызов до срабатывания заменяет прежнее расписание. */
  schedule(callback: () => void, delayMs: number): void;
  /** Отменяет отложенный вызов, если он есть. Безопасен, когда вызова нет. */
  cancel(): void;
}

/** Создаёт тикер с одиночным отложенным вызовом. */
export function createTicker(): Ticker {
  let handle: ReturnType<typeof setTimeout> | null = null;

  return {
    schedule(callback, delayMs) {
      if (handle !== null) {
        globalThis.clearTimeout(handle);
      }
      handle = globalThis.setTimeout(() => {
        handle = null;
        callback();
      }, delayMs);
    },
    cancel() {
      if (handle !== null) {
        globalThis.clearTimeout(handle);
        handle = null;
      }
    },
  };
}
