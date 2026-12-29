/**
 * Полоса синхронизации сверху страницы.
 *
 * Пока идёт запрос к серверу — полоса видна и «ползёт» (акцентный цвет);
 * сохранилось — зелёная, ошибка — красная; обе гаснут через 3 с.
 * idle — гаснет немедленно. Новое set('syncing') отменяет назначенное скрытие.
 */
import type { SyncStatus } from '../domain/types';
import type { Ticker } from '../services/ticker';

/** Сколько полоса остаётся видимой в состояниях synced/error, мс. */
export const SYNC_PROGRESS_HIDE_MS = 3_000;

/** Состояние полосы: пока идёт запрос — ползёт, сохранилось — зелёная, ошибка — красная. */
export type SyncProgressState = 'syncing' | 'synced' | 'error';

/** Представление полосы синхронизации. */
export interface SyncProgressView {
  /** Переводит полосу в состояние статуса. */
  set(status: SyncStatus): void;
  /** Прячет полосу. */
  hide(): void;
  /** Текущее состояние или null, когда полоса скрыта. */
  state(): SyncProgressState | null;
}

/** Создаёт представление полосы синхронизации в элементе bar. */
export function createSyncProgressView(bar: HTMLElement, deps: { ticker: Ticker }): SyncProgressView {
  let current: SyncProgressState | null = null;

  return {
    set(status) {
      switch (status) {
        case 'syncing':
          deps.ticker.cancel();
          bar.hidden = false;
          bar.dataset.state = 'syncing';
          current = 'syncing';
          break;
        case 'synced':
          bar.hidden = false;
          bar.dataset.state = 'synced';
          current = 'synced';
          deps.ticker.schedule(() => {
            bar.hidden = true;
            bar.removeAttribute('data-state');
            current = null;
          }, SYNC_PROGRESS_HIDE_MS);
          break;
        case 'error':
        case 'offline':
          bar.hidden = false;
          bar.dataset.state = 'error';
          current = 'error';
          deps.ticker.schedule(() => {
            bar.hidden = true;
            bar.removeAttribute('data-state');
            current = null;
          }, SYNC_PROGRESS_HIDE_MS);
          break;
        case 'idle':
          bar.hidden = true;
          bar.removeAttribute('data-state');
          current = null;
          break;
      }
    },

    hide() {
      deps.ticker.cancel();
      bar.hidden = true;
      bar.removeAttribute('data-state');
      current = null;
    },

    state() {
      return current;
    },
  };
}
