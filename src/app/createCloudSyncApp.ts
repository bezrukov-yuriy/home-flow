import {
  parseSyncAnchor,
  resolveSyncByAnchor,
  serializeSyncAnchor,
  describeSyncConflict,
  resolveSyncConflict,
  SERVER_UNAVAILABLE_MESSAGE,
  syncErrorMessage,
} from '../domain/cloudSync';
import type { SyncAnchor } from '../domain/cloudSync';
import { isServerUnavailable } from '../domain/serviceError';
import { buildConfigObject, readConfigValues } from '../domain/config';
import type { ConfigSection } from '../domain/dataOverview';
import type { AuthEvent, AuthUser, ServiceError, SyncStatus } from '../domain/types';
import type { AuthService } from '../services/authService';
import type { Clock } from '../services/clock';
import type { CloudConfigService } from '../services/cloudConfigService';
import type { KeyValueStorage, StorageChanges, SyncAnchorStorage } from '../services/storage';
import type { Ticker } from '../services/ticker';
import type { CloudSyncView } from '../ui/cloudSyncView';
import type { ServerNoticeView } from '../ui/serverNoticeView';
import type { SyncProgressView } from '../ui/syncProgressView';

/**
 * Debounce отложенного сохранения: каждое изменение заново запускает отсчёт (Ticker.schedule заменяет
 * прежнее расписание), поэтому изменения копятся, пока пользователь вводит текст, и уходят одним
 * запросом через 5 секунд после последнего изменения.
 */
export const CLOUD_SYNC_DELAY_MS = 5_000;

/** Извещение о недоступном сервере — не чаще раза в SERVER_NOTICE_INTERVAL_MS. */
export const SERVER_NOTICE_INTERVAL_MS = 60_000;

/** Пояснения к ошибкам облачной синхронизации. */
export const CLOUD_SYNC_MESSAGES = {
  /** Хранилище браузера недоступно: прочитать данные для облака нельзя. */
  storageUnavailable: 'Хранилище недоступно: данные не сохранились в облако',
  /** Хранилище браузера недоступно: облачные данные в него не записаны. */
  notWritten: 'Хранилище недоступно: данные из облака не загружены',
  /** Облако вернуло не конфигурацию этого приложения. */
  unreadable: 'Данные в облаке не читаются: данные браузера не изменены',
} as const;

/** События, с которых начинается сеанс: вход, восстановление пароля, поздно восстановленная сессия. */
const OPEN_SESSION_EVENTS: ReadonlySet<AuthEvent['type']> = new Set(['signed-in', 'password-recovery', 'token-refreshed']);

/** Зависимости для создания приложения облачной синхронизации. */
export interface CloudSyncAppDependencies {
  /** Ключи хранилища, входящие в конфигурацию; изменения прочих ключей синхронизацию не запускают. */
  readonly keys: readonly string[];
  /** Хранилище браузера: источник данных для облака и приёмник облачных данных. */
  readonly storage: KeyValueStorage;
  /** Сигнал «данные изменились» — записи в хранилище браузера (StorageChanges). */
  readonly changes: StorageChanges;
  readonly auth: AuthService;
  readonly cloud: CloudConfigService;
  readonly clock: Clock;
  /** Отложенное сохранение: новое расписание заменяет прежнее. */
  readonly ticker: Ticker;
  readonly view: CloudSyncView;
  /** Вызывается после записи облачной конфигурации в хранилище: приложения вкладок перечитывают его. */
  readonly onApplied: () => void;
  /** Полоса синхронизации сверху страницы; без неё полосы нет. */
  readonly progress?: SyncProgressView;
  /** Извещение «сервер недоступен»; без него сообщение не показывается. */
  readonly serverNotice?: ServerNoticeView;
  /** Разделы данных с названиями — ими описывается конфликт; без них названиями служат сами ключи. */
  readonly sections?: readonly ConfigSection[];
  /** Момент последнего изменения данных браузера в миллисекундах или null — неизвестен. */
  readonly localModifiedAt?: () => number | null;
  /**
   * След прошлой сверки (domain/cloudSync.ts, SyncAnchor): с какой версией облака данные
   * браузера совпадали в последний раз. По нему расхождение, где изменилась только одна
   * сторона, решается без вопроса; без хранилища каждое расхождение решает пользователь.
   */
  readonly anchor?: SyncAnchorStorage;
}

/** Приложение облачной синхронизации. */
export interface CloudSyncApp {
  start(): void;
  stop(): void;
  /** Повторяет неудачное действие: сверку с облаком после входа или сохранение изменений. */
  retry(): void;
}

/**
 * Создаёт приложение облачной синхронизации.
 *
 * Принцип offline-first: приложение сразу работает с хранилищем браузера, облако — его зеркало.
 * Приложение ничего не знает о сервере: аккаунт и облако — интерфейсы AuthService и CloudConfigService,
 * вопрос пользователю и индикатор — CloudSyncView.
 *
 * После входа данные браузера сверяются с облаком (resolveSyncConflict): пустая сторона заполняется
 * данными непустой, при расхождении выбирает пользователь — кроме случая, когда с прошлой сверки
 * изменилась только одна сторона: его решает след сверки (resolveSyncByAnchor) без вопроса.
 * После каждой успешной сверки — загрузки, совпадения или сохранения — след обновляется: версия
 * облака и снимок данных браузера на этот момент. Вход — событие входа или восстановленная
 * после запуска сессия: без сети при старте она не восстановилась, а обновление токена SDK присылает,
 * когда сеть появляется. Сервер, недоступный при запуске, сообщает о себе тем же событием того же
 * пользователя: неудачные сверка или сохранение повторяются сами. Дальше каждая запись в хранилище
 * по ключам конфигурации запускает отложенное
 * сохранение всего снимка данных. При выходе данные браузера остаются — приложение продолжает работать
 * с ними без аккаунта.
 *
 * При конфликте данные передаются в askConflict с описанием: время изменения каждой стороны,
 * какая сторона свежее (если известен localModifiedAt), и различия по разделам.
 */
export function createCloudSyncApp(deps: CloudSyncAppDependencies): CloudSyncApp {
  let started = false;
  /** Номер сеанса: результат запроса прежнего сеанса или остановленного приложения игнорируется. */
  let session = 0;
  let user: AuthUser | null = null;
  /** Данные после входа сверены с облаком: изменения можно сохранять. */
  let ready = false;
  /** Есть изменения, которых нет в облаке. */
  let dirty = false;
  /** Запрос сохранения в полёте. */
  let saving = false;
  /** Приложение само записывает облачные данные в хранилище — это не изменение пользователя. */
  let applying = false;
  let stopAuth: (() => void) | null = null;
  let stopChanges: (() => void) | null = null;
  /** Момент последнего показа извещения «сервер недоступен». */
  let lastNoticeAt: number | null = null;

  /** Извещение «база данных недоступна» — не чаще раза в SERVER_NOTICE_INTERVAL_MS. */
  function notifyServerUnavailable(): void {
    const now = deps.clock.now().getTime();
    if (lastNoticeAt !== null && now - lastNoticeAt < SERVER_NOTICE_INTERVAL_MS) {
      return;
    }
    lastNoticeAt = now;
    deps.serverNotice?.show(SERVER_UNAVAILABLE_MESSAGE);
  }

  function show(status: SyncStatus, error: string | null = null): void {
    deps.view.setStatus(status);
    deps.view.setError(error);
    deps.progress?.set(status);
  }

  /** Неудачный ответ облака: нет сети или сбой. */
  function showCloudFailure(error: ServiceError): void {
    if (isServerUnavailable(error)) {
      notifyServerUnavailable();
    }
    show(error.network ? 'offline' : 'error', syncErrorMessage(error));
  }

  /** Пользователь вышел: отправка в облако останавливается, данные браузера остаются. */
  function signedOut(): void {
    lastNoticeAt = null;
    session += 1;
    user = null;
    ready = false;
    dirty = false;
    saving = false;
    deps.ticker.cancel();
    deps.view.setAccount(null);
    show('idle');
  }

  /** Значения снимка хранилища текстом: null (по ключу ничего не сохранено) — пустой строкой. */
  function snapshotValues(stored: ReadonlyMap<string, string | null>): Map<string, string> {
    return new Map(Array.from(stored, ([key, text]) => [key, text ?? ''] as const));
  }

  /**
   * Запоминает сверку (след): данные values пользователя userId совпадают с версией облака
   * cloudUpdatedAt. Без версии облака след остаётся прежним — сверка была не с чем сравнивать.
   * Неудачная запись ничего не ломает: следующая сверка спросит пользователя.
   */
  function rememberSync(userId: string, cloudUpdatedAt: string | null, values: ReadonlyMap<string, string>): void {
    if (deps.anchor === undefined || cloudUpdatedAt === null) {
      return;
    }
    deps.anchor.save(serializeSyncAnchor({ userId, cloudUpdatedAt, values }));
  }

  /** След сверки этого пользователя или null: хранилища нет, след не читается или он другого пользователя. */
  function readAnchor(userId: string): SyncAnchor | null {
    if (deps.anchor === undefined) {
      return null;
    }
    const anchor = parseSyncAnchor(deps.anchor.load());
    return anchor !== null && anchor.userId === userId ? anchor : null;
  }

  /** Сохраняет снимок данных браузера в облако. */
  async function save(): Promise<void> {
    if (!started || user === null || !ready || saving) {
      return;
    }
    const current = session;
    const userId = user.id;
    const stored = deps.storage.readAll(deps.keys);
    if (stored === null) {
      dirty = true;
      show('error', CLOUD_SYNC_MESSAGES.storageUnavailable);
      return;
    }

    saving = true;
    dirty = false;
    show('syncing');
    const result = await deps.cloud.saveUserConfig(userId, buildConfigObject(stored, deps.clock.now()));
    // Запрос удался — облако хранит ровно отправленный снимок. След фиксируется и тогда, когда сеанс
    // уже сменился: следующая сверка этого пользователя должна знать версию облака.
    if (result.ok) {
      rememberSync(userId, result.updatedAt, snapshotValues(stored));
    }
    if (!started || current !== session) {
      return;
    }
    saving = false;

    // Пока шёл запрос, данные изменились: сохраняем заново, статус остаётся «Синхронизация…».
    if (dirty) {
      deps.ticker.schedule(() => {
        void save();
      }, CLOUD_SYNC_DELAY_MS);
      return;
    }
    if (result.ok) {
      show('synced');
      return;
    }
    dirty = true;
    showCloudFailure(result.error);
  }

  /** Запись в хранилище по ключу конфигурации: отложенное сохранение — debounce, новое изменение переносит его. */
  function onChange(key: string): void {
    if (applying || user === null || !ready || !deps.keys.includes(key)) {
      return;
    }
    dirty = true;
    show('syncing');
    deps.ticker.schedule(() => {
      void save();
    }, CLOUD_SYNC_DELAY_MS);
  }

  /** Пользователь вошёл: сверяет данные браузера с облаком и наводит порядок. */
  async function syncAfterSignIn(signedIn: AuthUser): Promise<void> {
    const current = ++session;
    user = signedIn;
    ready = false;
    dirty = false;
    saving = false;
    deps.ticker.cancel();
    deps.view.setAccount(signedIn);
    // Пока данные сверяются с облаком, видно, что синхронизация идёт, а не уже закончилась.
    show('syncing');

    const fetched = await deps.cloud.fetchUserConfig(signedIn.id);
    if (!started || current !== session) {
      return;
    }
    if (!fetched.ok) {
      // Облако недоступно: данные браузера не трогаем и ничего не отправляем, пока не сверимся.
      showCloudFailure(fetched.error);
      return;
    }
    const cloud = fetched.config === null ? null : readConfigValues(fetched.config, deps.keys);
    if (cloud !== null && !cloud.ok) {
      show('error', CLOUD_SYNC_MESSAGES.unreadable);
      return;
    }
    const local = deps.storage.readAll(deps.keys);
    if (local === null) {
      show('error', CLOUD_SYNC_MESSAGES.storageUnavailable);
      return;
    }

    const cloudValues = cloud === null ? null : cloud.values;
    let action = resolveSyncConflict(deps.keys, local, cloudValues);
    if (action === 'ask') {
      // Изменилась только одна сторона с прошлой сверки — решает след: облако не менялось → upload,
      // данные браузера не менялись → download. Иначе — вопрос пользователю.
      const anchor = readAnchor(signedIn.id);
      const automatic = anchor === null ? null : resolveSyncByAnchor(deps.keys, local, anchor, fetched.updatedAt);
      if (automatic !== null) {
        action = automatic;
      } else {
        // Строим описание конфликта: время изменения, какая сторона свежее и что отличается.
        const sections = deps.sections ?? deps.keys.map((key) => ({ key, label: key }));
        const cloudVals = cloudValues ?? new Map<string, string>();
        const info = describeSyncConflict(deps.keys, sections, local, cloudVals,
          deps.localModifiedAt?.() ?? null, fetched.updatedAt, deps.clock.now());
        const choice = await deps.view.askConflict(info);
        if (!started || current !== session) {
          return;
        }
        action = choice === null ? 'none' : choice === 'cloud' ? 'download' : 'upload';
      }
    }

    ready = true;
    if (action === 'upload') {
      dirty = true;
      await save();
      return;
    }
    show('idle');
    if (action === 'none' || cloudValues === null) {
      // Данные совпадают: след — эта версия облака.
      if (action === 'none' && cloudValues !== null) {
        rememberSync(signedIn.id, fetched.updatedAt, cloudValues);
      }
      return;
    }

    applying = true;
    const written = deps.storage.writeAll(cloudValues);
    applying = false;
    if (!written) {
      ready = false;
      show('error', CLOUD_SYNC_MESSAGES.notWritten);
      return;
    }
    rememberSync(signedIn.id, fetched.updatedAt, cloudValues);
    deps.onApplied();
  }

  const app: CloudSyncApp = {
    start() {
      if (started) {
        return;
      }
      started = true;

      // Исходное состояние: никто не вошёл, ничего не сохраняется.
      signedOut();

      stopAuth = deps.auth.onAuthStateChange((event) => {
        if (event.type === 'signed-out') {
          signedOut();
          return;
        }
        // Сервер недоступен: событие с пользователем — не запускает syncAfterSignIn.
        if (event.type === 'server-unavailable') {
          notifyServerUnavailable();
          return;
        }
        // Событие нового пользователя открывает сеанс. Обновление токена — тоже: событие приходит
        // и тогда, когда сохранённая сессия восстановилась уже после запуска (без сети getSession при
        // старте её не вернул) — это вход, без него синхронизация ждала бы перезагрузки страницы.
        if (event.user !== null && event.user.id !== user?.id && OPEN_SESSION_EVENTS.has(event.type)) {
          void syncAfterSignIn(event.user);
          return;
        }
        // Тот же пользователь: обновление токена в работающем сеансе сеанс не перезапускает —
        // сеанс уже обрабатывается. Исключение — сервер снова ответил на проверку сессии после
        // недоступности (сервис авторизации присылает token-refreshed только после повтора):
        // сверка или сохранение, неудачные без сервера, повторяются сами, без «Повторить».
        if (event.type === 'token-refreshed' && event.user !== null && (!ready || dirty)) {
          app.retry();
        }
      });
      stopChanges = deps.changes.subscribe(onChange);

      void deps.auth.getSession().then((current) => {
        // Событие входа могло прийти раньше ответа: тогда сеанс уже обрабатывается.
        if (started && current !== null && user === null) {
          void syncAfterSignIn(current);
        }
      });
    },
    stop() {
      if (!started) {
        return;
      }
      started = false;
      session += 1;
      ready = false;
      saving = false;
      deps.ticker.cancel();
      deps.serverNotice?.hide();
      deps.progress?.hide();

      if (stopAuth !== null) {
        stopAuth();
        stopAuth = null;
      }
      if (stopChanges !== null) {
        stopChanges();
        stopChanges = null;
      }
    },
    retry() {
      if (!started || user === null) {
        return;
      }
      if (!ready) {
        // Сверка с облаком после входа не удалась: начинаем её заново.
        void syncAfterSignIn(user);
        return;
      }
      if (saving) {
        return;
      }
      deps.ticker.cancel();
      dirty = true;
      void save();
    },
  };

  return app;
}
