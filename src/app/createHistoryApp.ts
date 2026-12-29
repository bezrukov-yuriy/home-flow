/**
 * Приложение «Версии данных»: локальная история снимков браузера.
 *
 * Хранит пять версий (10 минут, 1 час, 6 часов, 1 день и 3 дня назад) расписания, задач и покупок,
 * к которым пользователь может вернуться из меню аккаунта («Версии данных»). После каждой записи
 * в хранилище по ключам конфигурации приложение берёт снимок; домен (`domain/dataHistory.ts`)
 * решает, дополнить последний или добавить новый, и удаляет устаревшие. Восстановление версии
 * записывает её значения обратно в наблюдаемое хранилище — через него изменение уходит в облако
 * как обычная запись приложения вкладок. Отмена возврата доступна через тост на 7 секунд.
 * Приложение не спрашивает пользователя ничего — всё происходит из меню аккаунта.
 */
import { EMPTY_STORED_TEXT } from '../domain/config';
import { captureSnapshot, observeSnapshot, pruneSnapshots, pushSnapshot, readHistory, selectVersions, writeHistory } from '../domain/dataHistory';
import type { DataHistory, HistoryVersion } from '../domain/dataHistory';
import { formatMoment } from '../domain/format';
import type { Clock } from '../services/clock';
import type { HistoryStorage, KeyValueStorage, StorageChanges } from '../services/storage';
import type { Ticker } from '../services/ticker';
import type { HistoryView } from '../ui/historyView';
import type { Undo } from './createUndo';

/** Отложенный снимок: записи по ключам конфигурации идут подряд, снимок берётся один — после них всех. */
export const HISTORY_CAPTURE_DELAY_MS = 0;

/** Тексты приложения истории. */
export const HISTORY_APP_MESSAGES = {
  /** Тост после возврата: данные заменены версией, снятой в этот момент. */
  restored: (moment: string): string => `Данные возвращены к версии «${moment}»`,
} as const;

/** Зависимости для создания приложения истории данных. */
export interface HistoryAppDependencies {
  /** Ключи хранилища, входящие в снимок: данные приложения. */
  readonly keys: readonly string[];
  /** Хранилище браузера: источник снимков и приёмник восстанавливаемых данных. */
  readonly storage: KeyValueStorage;
  /** Сигнал «данные изменились» — записи в хранилище браузера (StorageChanges). */
  readonly changes: StorageChanges;
  /** Хранилище самой истории: снимки одним JSON-текстом. */
  readonly history: HistoryStorage;
  readonly clock: Clock;
  /** Отложенный снимок: новое расписание заменяет прежнее. */
  readonly ticker: Ticker;
  readonly view: HistoryView;
  /** Вызывается после записи восстановленных данных: приложения вкладок перечитывают хранилище. */
  readonly onRestored: () => void;
  /** Отмена возврата тостом «Отменить»; без неё тоста нет. */
  readonly undo?: Undo;
}

/** Приложение истории данных. */
export interface HistoryApp {
  start(): void;
  stop(): void;
  /** Версии для окна — по одной на каждый срок (domain/dataHistory.ts, selectVersions). */
  versions(): readonly HistoryVersion[];
  /** Открывает окно с текущими версиями. */
  open(): void;
  /** Возвращает данные к версии; false — вернуть нечего или хранилище недоступно. */
  restore(version: HistoryVersion): boolean;
  /** Момент последнего изменения данных браузера (мс); null — неизвестно. */
  lastModifiedAt(): number | null;
}

/** Создаёт приложение истории данных. */
export function createHistoryApp(deps: HistoryAppDependencies): HistoryApp {
  let started = false;
  let history: DataHistory = { updatedAt: null, snapshots: [] };
  let stopChanges: (() => void) | null = null;
  let stopRestore: (() => void) | null = null;

  function persist(next: DataHistory): void {
    deps.history.save(writeHistory(next));
    history = next;
  }

  function capture(): void {
    if (!started) {
      return;
    }
    const data = deps.storage.readAll(deps.keys);
    if (data === null) {
      return;
    }
    const next = captureSnapshot(history, deps.keys, data, deps.clock.now().getTime());
    if (next !== history) {
      persist(next);
    }
  }

  /**
   * Замечает состояние при запуске: оно отличается от последнего снимка, если страница была закрыта
   * с незаписанным изменением или хранилище менялось вне приложения. Время изменения данных остаётся
   * прежним — когда оно изменилось, неизвестно.
   */
  function observeCurrent(): void {
    const now = deps.clock.now().getTime();
    const pruned = pruneSnapshots(history, now);
    const data = deps.storage.readAll(deps.keys);
    // Хранилище недоступно — остаётся то, что сохранено; иначе замечаем текущее состояние.
    persist(data === null ? pruned : observeSnapshot(pruned, deps.keys, data, now));
  }

  /** Значения снимка для записи в хранилище: null — по ключу ничего не было — становится пустым текстом. */
  function toStoredValues(data: ReadonlyMap<string, string | null>): Map<string, string> {
    const values = new Map<string, string>();
    for (const key of deps.keys) {
      values.set(key, data.get(key) ?? EMPTY_STORED_TEXT);
    }
    return values;
  }

  /** Записывает данные в хранилище и снимает их явным снимком: состояние стало другим сейчас. */
  function writeData(data: ReadonlyMap<string, string | null>): boolean {
    const values = toStoredValues(data);
    if (!deps.storage.writeAll(values)) {
      return false;
    }
    // Запись в хранилище вызовет и отложенный снимок, но тот найдёт те же данные и ничего не добавит.
    persist(pushSnapshot(history, deps.keys, values, deps.clock.now().getTime()));
    return true;
  }

  const app: HistoryApp = {
    start() {
      if (started) {
        return;
      }
      started = true;

      // Загружаем сохранённую историю и замечаем текущее состояние.
      history = readHistory(deps.history.load(), deps.keys);
      observeCurrent();

      // Подписка на изменения: запись в ключ конфигурации → отложенный снимок.
      stopChanges = deps.changes.subscribe((key) => {
        if (deps.keys.includes(key)) {
          deps.ticker.schedule(capture, HISTORY_CAPTURE_DELAY_MS);
        }
      });

      // Кнопка «Вернуть» в окне → восстановление версии.
      stopRestore = deps.view.onRestore((version) => {
        app.restore(version);
      });
    },

    stop() {
      if (!started) {
        return;
      }
      started = false;
      deps.ticker.cancel();
      if (stopChanges !== null) {
        stopChanges();
        stopChanges = null;
      }
      if (stopRestore !== null) {
        stopRestore();
        stopRestore = null;
      }
    },

    versions() {
      const current = deps.storage.readAll(deps.keys);
      return selectVersions(history, deps.keys, current, deps.clock.now().getTime());
    },

    open() {
      // Предпросмотр в окне сравнивает каждую версию с текущими данными — их и получает представление.
      deps.view.render(app.versions(), deps.clock.now(), deps.storage.readAll(deps.keys));
      deps.view.open();
    },

    restore(version) {
      if (!started || version.availability !== 'available' || version.snapshot === null) {
        return false;
      }

      // Данные до возврата: их вернёт «Отменить» в тосте.
      const currentData = deps.storage.readAll(deps.keys);
      if (currentData === null) {
        return false;
      }

      const snapshot = version.snapshot;
      if (!writeData(snapshot.data)) {
        return false;
      }

      deps.view.close();
      deps.onRestored();

      if (deps.undo !== undefined) {
        deps.undo.push({
          label: HISTORY_APP_MESSAGES.restored(formatMoment(deps.clock.now(), new Date(snapshot.at))),
          restore() {
            if (writeData(currentData)) {
              deps.onRestored();
            }
          },
        });
      }

      return true;
    },

    lastModifiedAt() {
      return history.updatedAt;
    },
  };

  return app;
}
