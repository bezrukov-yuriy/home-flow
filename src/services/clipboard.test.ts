import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { createSystemClipboard } from './clipboard';

/** Окно браузера в тесте: с буфером обмена или без него. */
interface Host {
  clipboard?: { writeText: Mock<(text: string) => Promise<void>> };
}

/** Фейковый Clipboard API окна с одним запланированным результатом записи. */
function hostWith(result: Promise<void>): Host {
  return { clipboard: { writeText: vi.fn<(text: string) => Promise<void>>().mockReturnValue(result) } };
}

/** Браузер отказал в записи: отказ исключением, как это делает настоящий Clipboard API. */
const refusal = (): Promise<void> => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'));

/** Браузер записал текст. */
const written = (): Promise<void> => Promise.resolve(undefined);

describe('createSystemClipboard', () => {
  it('passes the text to the window clipboard and reports success', async () => {
    const host = hostWith(written());

    await expect(createSystemClipboard(() => host).writeText('огурцы - 1 кг\nяйца - 10')).resolves.toEqual({ ok: true });
    expect(host.clipboard?.writeText.mock.calls).toEqual([['огурцы - 1 кг\nяйца - 10']]);
  });

  it('a refusal of the browser is a result, not an exception: the code is the error name, the text is its message, it is not a network error', async () => {
    const clipboard = createSystemClipboard(() => hostWith(refusal()));

    await expect(clipboard.writeText('огурцы - 1 кг')).resolves.toEqual({
      ok: false,
      error: { code: 'NotAllowedError', message: 'Write permission denied.', network: false },
    });
  });

  it('a rejection without a name and message gives an error without a code and text', async () => {
    const clipboard = createSystemClipboard(() => hostWith(Promise.reject('отказ')));

    await expect(clipboard.writeText('огурцы - 1 кг')).resolves.toEqual({
      ok: false,
      error: { code: null, message: null, network: false },
    });
  });

  it('a window without the Clipboard API: the result names the missing API', async () => {
    const host: Host = {};

    await expect(createSystemClipboard(() => host).writeText('огурцы - 1 кг')).resolves.toEqual({
      ok: false,
      error: { code: 'clipboard-unavailable', message: null, network: false },
    });
  });

  it('each write goes to the clipboard the window has at that moment, with the text as given', async () => {
    const first = hostWith(written());
    const second = hostWith(written());
    const host: Host = { clipboard: first.clipboard };
    const clipboard = createSystemClipboard(() => host);

    await expect(clipboard.writeText('хлеб - 1 шт')).resolves.toEqual({ ok: true });
    host.clipboard = second.clipboard;
    await expect(clipboard.writeText('молоко - 5 л')).resolves.toEqual({ ok: true });

    expect(first.clipboard?.writeText.mock.calls).toEqual([['хлеб - 1 шт']]);
    expect(second.clipboard?.writeText.mock.calls).toEqual([['молоко - 5 л']]);
  });
});
