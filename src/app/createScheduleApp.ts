import type { ParseResult, ScheduleEvent, TimelineEntry } from '../domain/types';
import type { Clock } from '../services/clock';
import type { ScheduleStorage } from '../services/storage';
import type { Ticker } from '../services/ticker';
import type { VisibilitySource } from '../services/visibility';
import type { DayScheduleView } from '../ui/dayScheduleView';
import {
  parseSchedule,
  parseStoredSchedule,
  scheduleText,
  serializeSchedule,
  toStoredEvent,
} from '../domain/schedule';
import { startedEvent, startedMessage, splitTimeline } from '../domain/timeline';
import { msUntilNextMinute } from '../domain/format';
import type { ToastView } from '../ui/toastView';

/** Зависимости для создания приложения расписания. */
export interface ScheduleAppDependencies {
  readonly input: HTMLTextAreaElement;
  readonly storage: ScheduleStorage;
  readonly clock: Clock;
  readonly ticker: Ticker;
  readonly view: DayScheduleView;
  /** По умолчанию — document. */
  readonly page?: VisibilitySource;
  /**
   * Тосты: начало ближайшего события объявляется сообщением «Началось: …» — на любой вкладке.
   * Без него событие просто исчезает из списка, как прежде.
   */
  readonly toast?: Pick<ToastView, 'show'>;
}

/** Приложение расписания дня. */
export interface ScheduleApp {
  start(): void;
  stop(): void;
  refresh(): void;
}

/** Запас, чтобы обновление приходило уже после границы минуты. */
export const TICK_GRACE_MS = 100;

/** Создаёт приложение расписания дня. */
export function createScheduleApp(
  deps: ScheduleAppDependencies,
): ScheduleApp {
  let started = false;
  let inputListener: (() => void) | null = null;
  let visibilityListener: (() => void) | null = null;
  /** Ближайшее событие прошлой отрисовки: по нему узнаётся, что событие началось. */
  let previousNext: TimelineEntry | null = null;

  /** Рисует результат разбора и планирует следующее обновление на границе минуты. */
  function show(result: ParseResult): void {
    const now = deps.clock.now();
    // Прошедшие события уходят в свёрнутый блок «Прошедшие сегодня», будущие — в список.
    const { upcoming, past } = splitTimeline(result.events, now);
    // Отсчёт обновляется каждую минуту — он не для программ чтения с экраном; объявляется
    // только начало события, и только после того, как событие уже было ближайшим.
    const startedNow = startedEvent(previousNext, now);
    if (startedNow !== null && deps.toast !== undefined) {
      deps.toast.show({ text: startedMessage(startedNow) });
    }
    previousNext = upcoming.next;
    deps.view.render(upcoming, result.issues, past);
    deps.ticker.cancel();
    deps.ticker.schedule(() => app.refresh(), msUntilNextMinute(now, TICK_GRACE_MS));
  }

  function refresh(): void {
    show(parseSchedule(deps.input.value));
  }

  /** Сохраняет распознанные события; если запись не удалась — показывает предупреждение. */
  function persist(events: readonly ScheduleEvent[]): void {
    const saved = deps.storage.save(serializeSchedule(events));
    deps.view.setStorageWarning(!saved);
  }

  /**
   * Заполняет поле ввода из хранилища.
   *
   * Расписание хранится JSON-массивом записей {icon, title, time}. Значение в старом
   * формате — исходный текст — тоже читается: если все его строки распознаны, хранилище
   * сразу перезаписывается в новом формате. Текст с проблемной строкой остаётся как есть
   * до первой правки: проблему нельзя молча удалить из хранилища.
   */
  function restore(): void {
    const saved = deps.storage.load();
    if (saved === null) {
      return;
    }

    const stored = parseStoredSchedule(saved);
    if (stored !== null) {
      deps.input.value = scheduleText(stored);
      return;
    }

    const result = parseSchedule(saved);
    if (result.issues.length > 0) {
      deps.input.value = saved;
      return;
    }
    deps.input.value = scheduleText(result.events.map(toStoredEvent));
    persist(result.events);
  }

  const app: ScheduleApp = {
    start() {
      if (started) {
        return;
      }
      started = true;
      // При запуске ничего не объявляется: начало события узнаётся только по прошлой отрисовке.
      previousNext = null;

      restore();

      inputListener = () => {
        const result = parseSchedule(deps.input.value);
        persist(result.events);
        show(result);
      };
      deps.input.addEventListener('input', inputListener);

      const page = deps.page ?? document;
      visibilityListener = () => {
        if (!page.hidden) {
          refresh();
        }
      };
      page.addEventListener('visibilitychange', visibilityListener);

      refresh();
    },
    stop() {
      if (!started) {
        return;
      }
      started = false;

      if (inputListener !== null) {
        deps.input.removeEventListener('input', inputListener);
        inputListener = null;
      }

      if (visibilityListener !== null) {
        const page = deps.page ?? document;
        page.removeEventListener('visibilitychange', visibilityListener);
        visibilityListener = null;
      }

      deps.ticker.cancel();
    },
    refresh,
  };

  return app;
}
