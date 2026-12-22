import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { ConfigApp, ConfigAppDependencies } from './createConfigApp';
import { CONFIG_MESSAGES, createConfigApp, LOAD_CONFIRM_MESSAGE } from './createConfigApp';
import { buildConfig, configFileName, parseConfig } from '../domain/config';
import type { Clock } from '../services/clock';
import type { ConfigFile } from '../services/configFile';
import type { KeyValueStorage } from '../services/storage';
import type { ConfigNotice, ConfigView } from '../ui/configView';

class FakeClock implements Clock {
  current: Date;
  constructor(now?: Date) {
    this.current = now ?? new Date(2026, 11, 17, 12, 0, 0);
  }
  now() {
    return this.current;
  }
}

const KEYS = ['day-schedule', 'todo-list'];
const SCHEDULE = '[{"icon":"🌅","title":"встать","time":"09:00"}]';
const VALID_FILE = buildConfig(new Map([['day-schedule', '[]'], ['todo-list', '[{"check":false,"title":"Первая","dateStart":"2026-12-17T09:00:00.000Z","dateEnd":""}]']]), new Date(2026, 11, 17, 12, 0, 0));

/** Даёт событиям и микрозадачам завершиться. */
function settle(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });
}

/** Значения успешного разбора; тест падает, если файл не разобрался. */
function valuesOf(text: string): ReadonlyMap<string, string> {
  const parsed = parseConfig(text, KEYS);
  if (!parsed.ok) {
    throw new Error(`файл не разобрался: ${parsed.reason}`);
  }
  return parsed.values;
}

describe('createConfigApp', () => {
  let clock: FakeClock;
  let storageReadMock: Mock<(keys: readonly string[]) => ReadonlyMap<string, string | null> | null>;
  let storageWriteMock: Mock<(values: ReadonlyMap<string, string>) => boolean>;
  let downloadMock: Mock<(name: string, text: string) => void>;
  let pickTextMock: Mock<() => Promise<string | null>>;
  let confirmMock: Mock<(message: string) => boolean>;
  let viewSetNoticeMock: Mock<(notice: ConfigNotice | null) => void>;
  let onImportedMock: Mock<() => void>;
  let saveButton: HTMLButtonElement;
  let loadButton: HTMLButtonElement;
  let app: ConfigApp;

  function makeDeps(overrides?: Partial<ConfigAppDependencies>): ConfigAppDependencies {
    const view: ConfigView = { setNotice: viewSetNoticeMock };
    const file: ConfigFile = { download: downloadMock, pickText: pickTextMock };
    const storage: KeyValueStorage = { readAll: storageReadMock, writeAll: storageWriteMock };
    return {
      saveButton,
      loadButton,
      keys: KEYS,
      storage,
      file,
      clock,
      confirmDialog: { confirm: confirmMock },
      view,
      onImported: onImportedMock,
      ...overrides,
    };
  }

  /** Нажимает «загрузить» и дожидается, пока файл text будет «выбран» и обработан. */
  async function pickFile(text: string | null): Promise<void> {
    pickTextMock.mockResolvedValue(text);
    loadButton.click();
    await settle();
  }

  beforeEach(() => {
    document.body.innerHTML = '';
    saveButton = document.createElement('button');
    loadButton = document.createElement('button');
    document.body.append(saveButton, loadButton);
    clock = new FakeClock();
    storageReadMock = vi.fn<(keys: readonly string[]) => ReadonlyMap<string, string | null> | null>();
    storageWriteMock = vi.fn<(values: ReadonlyMap<string, string>) => boolean>().mockReturnValue(true);
    downloadMock = vi.fn<(name: string, text: string) => void>();
    pickTextMock = vi.fn<() => Promise<string | null>>().mockResolvedValue(null);
    confirmMock = vi.fn<(message: string) => boolean>().mockReturnValue(true);
    viewSetNoticeMock = vi.fn<(notice: ConfigNotice | null) => void>();
    onImportedMock = vi.fn<() => void>();
    app = createConfigApp(makeDeps());
  });

  afterEach(() => {
    app.stop();
    document.body.innerHTML = '';
  });

  it('start() alone shows no message and does not touch storage or files', () => {
    app.start();

    expect(viewSetNoticeMock).not.toHaveBeenCalled();
    expect(storageReadMock).not.toHaveBeenCalled();
    expect(downloadMock).not.toHaveBeenCalled();
    expect(pickTextMock).not.toHaveBeenCalled();
  });

  describe('save', () => {
    it('offers the stored values as a file named after the date and shows an info message', () => {
      storageReadMock.mockReturnValue(new Map([['day-schedule', SCHEDULE], ['todo-list', null]]));
      app.start();

      saveButton.click();

      expect(storageReadMock).toHaveBeenCalledTimes(1);
      expect(storageReadMock).toHaveBeenCalledWith(KEYS);
      expect(downloadMock).toHaveBeenCalledTimes(1);
      const name = downloadMock.mock.calls[0]?.[0];
      const text = downloadMock.mock.calls[0]?.[1] ?? '';
      expect(name).toBe(configFileName(clock.now()));
      expect(name).toBe('home-flow-2026-12-17.json');
      expect(valuesOf(text).get('day-schedule')).toBe(SCHEDULE);
      expect(valuesOf(text).get('todo-list')).toBe('');
      expect(viewSetNoticeMock).toHaveBeenCalledTimes(1);
      expect(viewSetNoticeMock).toHaveBeenCalledWith({ kind: 'info', text: CONFIG_MESSAGES.saved('home-flow-2026-12-17.json') });
      expect(confirmMock).not.toHaveBeenCalled();
      expect(storageWriteMock).not.toHaveBeenCalled();
    });

    it('a clock date change gives the next file another name', () => {
      storageReadMock.mockReturnValue(new Map());
      app.start();

      clock.current = new Date(2026, 11, 18, 9, 30);
      saveButton.click();

      expect(downloadMock.mock.calls[0]?.[0]).toBe('home-flow-2026-12-18.json');
    });

    it('unavailable storage → warning, no file is offered', () => {
      storageReadMock.mockReturnValue(null);
      app.start();

      saveButton.click();

      expect(downloadMock).not.toHaveBeenCalled();
      expect(viewSetNoticeMock).toHaveBeenLastCalledWith({ kind: 'warning', text: CONFIG_MESSAGES.nothingToSave });
    });

    it('a download that throws → warning about the file', () => {
      storageReadMock.mockReturnValue(new Map());
      downloadMock.mockImplementation(() => {
        throw new Error('no Blob URLs');
      });
      app.start();

      saveButton.click();

      expect(viewSetNoticeMock).toHaveBeenCalledTimes(1);
      expect(viewSetNoticeMock).toHaveBeenCalledWith({ kind: 'warning', text: CONFIG_MESSAGES.notDownloaded });
    });

    it('each click saves the current state of the storage', () => {
      app.start();
      storageReadMock.mockReturnValueOnce(new Map([['day-schedule', '[]'], ['todo-list', '[]']]));
      saveButton.click();
      storageReadMock.mockReturnValueOnce(
        new Map([['day-schedule', SCHEDULE], ['todo-list', '[{"check":true}]']]),
      );
      saveButton.click();

      expect(downloadMock).toHaveBeenCalledTimes(2);
      expect(valuesOf(downloadMock.mock.calls[0]?.[1] ?? '').get('todo-list')).toBe('[]');
      expect(valuesOf(downloadMock.mock.calls[1]?.[1] ?? '').get('day-schedule')).toBe(SCHEDULE);
    });
  });

  describe('load', () => {
    it('a valid file: after confirmation the storage is rewritten for every key and the apps are told to re-read it', async () => {
      app.start();

      await pickFile(VALID_FILE);

      expect(confirmMock).toHaveBeenCalledTimes(1);
      expect(confirmMock).toHaveBeenCalledWith(LOAD_CONFIRM_MESSAGE);
      expect(storageWriteMock).toHaveBeenCalledTimes(1);
      const written = storageWriteMock.mock.calls[0]?.[0];
      expect(written).toEqual(
        new Map([
          ['day-schedule', '[]'],
          ['todo-list', '[{"check":false,"title":"Первая","dateStart":"2026-12-17T09:00:00.000Z","dateEnd":""}]'],
        ]),
      );
      expect(onImportedMock).toHaveBeenCalledTimes(1);
      expect(viewSetNoticeMock).toHaveBeenCalledTimes(1);
      expect(viewSetNoticeMock).toHaveBeenCalledWith({ kind: 'info', text: CONFIG_MESSAGES.loaded });
    });

    it('a key missing from the file is erased with an empty string', async () => {
      app.start();

      await pickFile('{"app":"home-flow","data":{"day-schedule":[]}}');

      expect(storageWriteMock.mock.calls[0]?.[0]).toEqual(new Map([['day-schedule', '[]'], ['todo-list', '']]));
      expect(onImportedMock).toHaveBeenCalledTimes(1);
    });

    it('a cancelled file chooser changes nothing', async () => {
      app.start();

      await pickFile(null);

      expect(confirmMock).not.toHaveBeenCalled();
      expect(storageWriteMock).not.toHaveBeenCalled();
      expect(onImportedMock).not.toHaveBeenCalled();
      expect(viewSetNoticeMock).not.toHaveBeenCalled();
    });

    it('a file that is not a configuration → warning, no confirmation, nothing written', async () => {
      app.start();

      await pickFile('{"app":"someone-else","data":{}}');

      expect(viewSetNoticeMock).toHaveBeenCalledWith({ kind: 'warning', text: CONFIG_MESSAGES.notConfig });
      expect(confirmMock).not.toHaveBeenCalled();
      expect(storageWriteMock).not.toHaveBeenCalled();
      expect(onImportedMock).not.toHaveBeenCalled();
    });

    it('a key with a wrong value type → warning naming the key', async () => {
      app.start();

      await pickFile('{"app":"home-flow","data":{"day-schedule":[],"todo-list":7}}');

      expect(viewSetNoticeMock).toHaveBeenCalledWith({ kind: 'warning', text: CONFIG_MESSAGES.badValue('todo-list') });
      expect(confirmMock).not.toHaveBeenCalled();
      expect(storageWriteMock).not.toHaveBeenCalled();
    });

    it('confirmation declined → nothing written, apps are not told, no new message', async () => {
      app.start();
      confirmMock.mockReturnValue(false);

      await pickFile(VALID_FILE);

      expect(confirmMock).toHaveBeenCalledTimes(1);
      expect(storageWriteMock).not.toHaveBeenCalled();
      expect(onImportedMock).not.toHaveBeenCalled();
      expect(viewSetNoticeMock).not.toHaveBeenCalled();
    });

    it('storage write fails → warning, apps are not told to re-read', async () => {
      app.start();
      storageWriteMock.mockReturnValue(false);

      await pickFile(VALID_FILE);

      expect(viewSetNoticeMock).toHaveBeenCalledTimes(1);
      expect(viewSetNoticeMock).toHaveBeenCalledWith({ kind: 'warning', text: CONFIG_MESSAGES.notWritten });
      expect(onImportedMock).not.toHaveBeenCalled();
    });

    it('a file that cannot be read → warning', async () => {
      app.start();
      pickTextMock.mockRejectedValue(new Error('read error'));

      loadButton.click();
      await settle();

      expect(viewSetNoticeMock).toHaveBeenCalledTimes(1);
      expect(viewSetNoticeMock).toHaveBeenCalledWith({ kind: 'warning', text: CONFIG_MESSAGES.unreadable });
      expect(confirmMock).not.toHaveBeenCalled();
      expect(storageWriteMock).not.toHaveBeenCalled();
    });

    it('a message of the previous load is replaced by the next result', async () => {
      app.start();

      await pickFile('not json');
      await pickFile(VALID_FILE);

      expect(viewSetNoticeMock).toHaveBeenNthCalledWith(1, { kind: 'warning', text: CONFIG_MESSAGES.notConfig });
      expect(viewSetNoticeMock).toHaveBeenNthCalledWith(2, { kind: 'info', text: CONFIG_MESSAGES.loaded });
    });

    it('stop() while the file chooser is open → the chosen file is ignored', async () => {
      app.start();
      let choose: (text: string | null) => void = () => undefined;
      pickTextMock.mockImplementation(
        () =>
          new Promise<string | null>((resolve) => {
            choose = resolve;
          }),
      );
      loadButton.click();
      app.stop();

      choose(VALID_FILE);
      await settle();

      expect(confirmMock).not.toHaveBeenCalled();
      expect(storageWriteMock).not.toHaveBeenCalled();
      expect(onImportedMock).not.toHaveBeenCalled();
      expect(viewSetNoticeMock).not.toHaveBeenCalled();
    });
  });

  it('stop(): the buttons no longer react; start() works again', async () => {
    app.start();
    app.stop();
    storageReadMock.mockReturnValue(new Map());

    saveButton.click();
    await pickFile(VALID_FILE);

    expect(downloadMock).not.toHaveBeenCalled();
    expect(pickTextMock).not.toHaveBeenCalled();
    expect(storageWriteMock).not.toHaveBeenCalled();

    app.start();
    saveButton.click();
    expect(downloadMock).toHaveBeenCalledTimes(1);
  });

  it('calling start() twice does not duplicate subscriptions', async () => {
    app.start();
    app.start();
    storageReadMock.mockReturnValue(new Map());

    saveButton.click();
    await pickFile(VALID_FILE);

    expect(downloadMock).toHaveBeenCalledTimes(1);
    expect(pickTextMock).toHaveBeenCalledTimes(1);
    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(storageWriteMock).toHaveBeenCalledTimes(1);
    expect(onImportedMock).toHaveBeenCalledTimes(1);
  });
});
