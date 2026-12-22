import { buildConfig, configFileName, parseConfig } from '../domain/config';
import type { Clock } from '../services/clock';
import type { ConfirmDialog } from '../services/confirm';
import type { ConfigFile } from '../services/configFile';
import type { KeyValueStorage } from '../services/storage';
import type { ConfigNoticeKind, ConfigView } from '../ui/configView';

/** Вопрос перед загрузкой конфигурации: текущие данные заменяются содержимым файла. */
export const LOAD_CONFIRM_MESSAGE = 'Заменить расписание и задачи данными из файла? Текущие данные будут удалены.';

/** Сообщения о результате работы с конфигурацией. */
export const CONFIG_MESSAGES = {
  /** Файл отдан на скачивание. */
  saved: (name: string): string => `Конфигурация сохранена в файл ${name}`,
  /** Файл прочитан и записан в хранилище. */
  loaded: 'Конфигурация загружена: прежние расписание и задачи заменены',
  /** Файл не является конфигурацией приложения. */
  notConfig: 'Это не файл конфигурации приложения. Нужен файл, сохранённый кнопкой сохранения.',
  /** У ключа в файле значение неподдерживаемого типа. */
  badValue: (key: string): string => `Файл не загружен: значение «${key}» должно быть массивом или строкой`,
  /** Файл выбран, но прочитать его не удалось. */
  unreadable: 'Не удалось прочитать файл',
  /** Файл не удалось отдать на скачивание. */
  notDownloaded: 'Не удалось сохранить файл',
  /** Хранилище недоступно при сохранении. */
  nothingToSave: 'Хранилище недоступно: сохранять нечего',
  /** Хранилище недоступно при загрузке. */
  notWritten: 'Хранилище недоступно: конфигурация не загружена',
} as const;

/** Зависимости для создания приложения конфигурации. */
export interface ConfigAppDependencies {
  readonly saveButton: HTMLButtonElement;
  readonly loadButton: HTMLButtonElement;
  /** Ключи хранилища, входящие в конфигурацию. */
  readonly keys: readonly string[];
  readonly storage: KeyValueStorage;
  readonly file: ConfigFile;
  readonly clock: Clock;
  readonly confirmDialog: ConfirmDialog;
  readonly view: ConfigView;
  /** Вызывается после записи загруженной конфигурации: приложения вкладок перечитывают хранилище. */
  readonly onImported: () => void;
}

/** Приложение конфигурации: сохранение данных хранилища в файл и загрузка из файла. */
export interface ConfigApp {
  start(): void;
  stop(): void;
}

/** Создаёт приложение конфигурации. */
export function createConfigApp(deps: ConfigAppDependencies): ConfigApp {
  let started = false;
  let saveListener: (() => void) | null = null;
  let loadListener: (() => void) | null = null;

  function show(kind: ConfigNoticeKind, text: string): void {
    deps.view.setNotice({ kind, text });
  }

  /** Отдаёт снимок хранилища — значения по ключам из deps.keys — в файл. */
  function save(): void {
    const stored = deps.storage.readAll(deps.keys);
    if (stored === null) {
      show('warning', CONFIG_MESSAGES.nothingToSave);
      return;
    }
    const now = deps.clock.now();
    const name = configFileName(now);
    try {
      deps.file.download(name, buildConfig(stored, now));
    }
    catch {
      show('warning', CONFIG_MESSAGES.notDownloaded);
      return;
    }
    show('info', CONFIG_MESSAGES.saved(name));
  }

  /**
   * Заменяет содержимое хранилища данными выбранного файла.
   * Файл предлагается подтвердить: прежние расписание и задачи удаляются.
   */
  async function load(): Promise<void> {
    let text: string | null;
    try {
      text = await deps.file.pickText();
    }
    catch {
      if (started) {
        show('warning', CONFIG_MESSAGES.unreadable);
      }
      return;
    }
    // Файл не выбран — или приложение уже остановлено, пока был открыт диалог.
    if (text === null || !started) {
      return;
    }

    const parsed = parseConfig(text, deps.keys);
    if (!parsed.ok) {
      const message =
        parsed.reason === 'format' ? CONFIG_MESSAGES.notConfig : CONFIG_MESSAGES.badValue(parsed.key ?? '');
      show('warning', message);
      return;
    }
    if (!deps.confirmDialog.confirm(LOAD_CONFIRM_MESSAGE)) {
      return;
    }
    if (!deps.storage.writeAll(parsed.values)) {
      show('warning', CONFIG_MESSAGES.notWritten);
      return;
    }
    deps.onImported();
    show('info', CONFIG_MESSAGES.loaded);
  }

  const app: ConfigApp = {
    start() {
      if (started) {
        return;
      }
      started = true;

      saveListener = () => {
        save();
      };
      deps.saveButton.addEventListener('click', saveListener);

      loadListener = () => {
        void load();
      };
      deps.loadButton.addEventListener('click', loadListener);
    },
    stop() {
      if (!started) {
        return;
      }
      started = false;

      if (saveListener !== null) {
        deps.saveButton.removeEventListener('click', saveListener);
        saveListener = null;
      }

      if (loadListener !== null) {
        deps.loadButton.removeEventListener('click', loadListener);
        loadListener = null;
      }
    },
  };

  return app;
}
