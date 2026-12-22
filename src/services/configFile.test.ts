import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfigFile } from './configFile';
import { createBrowserConfigFile } from './configFile';

/** Отлавливает поле выбора файла, которое открывает pickText, чтобы задать в нём файл. */
function catchPicker(): { get: () => HTMLInputElement | null } {
  const caught: { element: HTMLInputElement | null } = { element: null };
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
    caught.element = this;
  });
  return { get: () => caught.element };
}

/** Подменяет click ссылки: запоминает ссылку, не переходя по ней. */
function catchAnchorClick(): { get: () => HTMLAnchorElement | null } {
  const caught: { element: HTMLAnchorElement | null } = { element: null };
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    caught.element = this;
  });
  return { get: () => caught.element };
}

/** Подменяет адреса объектов в памяти: запоминает отданный объект, возвращает фиктивный адрес. */
function catchObjectUrl(): { get: () => Blob | null } {
  let offered: Blob | null = null;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((object) => {
    if (object instanceof Blob) {
      offered = object;
    }
    return 'blob:test/config';
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  return { get: () => offered };
}

/** Список из одного файла — как FileList поля выбора. */
function oneFile(file: File): FileList {
  const files = [file];
  return {
    0: file,
    length: 1,
    item: (index) => (index === 0 ? file : null),
    [Symbol.iterator]: () => files[Symbol.iterator](),
  };
}

/** Даёт событиям и микрозадачам завершиться. */
function settle(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });
}

describe('createBrowserConfigFile', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('download offers a JSON object under the given name through a hidden link that is removed afterwards', () => {
    const objectUrl = catchObjectUrl();
    const anchor = catchAnchorClick();
    const file: ConfigFile = createBrowserConfigFile();

    file.download('home-flow-2026-12-17.json', '{}');

    expect(objectUrl.get()).toBeInstanceOf(Blob);
    expect(objectUrl.get()?.type).toBe('application/json');
    expect(anchor.get()?.getAttribute('href')).toBe('blob:test/config');
    expect(anchor.get()?.getAttribute('download')).toBe('home-flow-2026-12-17.json');
    expect(anchor.get()?.hidden).toBe(true);
    expect(document.querySelector('a')).toBeNull();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });

  it('download gives the link the exact text of the file', async () => {
    const objectUrl = catchObjectUrl();
    catchAnchorClick();
    const text = '{\n  "app": "home-flow"\n}\n';

    createBrowserConfigFile().download('config.json', text);

    expect(await objectUrl.get()?.text()).toBe(text);
  });

  it('pickText opens a hidden JSON file chooser and resolves the text of the chosen file', async () => {
    const picker = catchPicker();
    const file = createBrowserConfigFile();

    const picking = file.pickText();
    const input = picker.get();
    expect(input?.type).toBe('file');
    expect(input?.getAttribute('accept')).toBe('.json,application/json');
    expect(input?.hidden).toBe(true);
    expect(document.querySelector('input[type="file"]')).toBe(input);

    const chosen = new File(['{"app":"home-flow"}'], 'config.json', { type: 'application/json' });
    if (input === null) {
      throw new Error('диалог выбора файла не открыт');
    }
    input.files = oneFile(chosen);
    input.dispatchEvent(new Event('change'));

    await expect(picking).resolves.toBe('{"app":"home-flow"}');
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });

  it('pickText resolves null when the chooser is cancelled and removes the field', async () => {
    const picker = catchPicker();
    const file = createBrowserConfigFile();

    const picking = file.pickText();
    picker.get()?.dispatchEvent(new Event('cancel'));

    await expect(picking).resolves.toBeNull();
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });

  it('pickText resolves null when the change event brings no file', async () => {
    const picker = catchPicker();
    const picking = createBrowserConfigFile().pickText();

    picker.get()?.dispatchEvent(new Event('change'));

    await expect(picking).resolves.toBeNull();
  });

  it('pickText rejects when the file cannot be read and removes the field', async () => {
    const picker = catchPicker();
    const picking = createBrowserConfigFile().pickText();
    const input = picker.get();
    const chosen = new File(['{}'], 'config.json');
    vi.spyOn(chosen, 'text').mockRejectedValue(new Error('read error'));
    if (input === null) {
      throw new Error('диалог выбора файла не открыт');
    }
    input.files = oneFile(chosen);
    input.dispatchEvent(new Event('change'));

    await expect(picking).rejects.toThrow('read error');
    await settle();
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });
});
