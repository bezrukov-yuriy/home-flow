// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { REQUEST_TIMEOUT_MS, requestJson, withRequestTimeout } from './http';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('REQUEST_TIMEOUT_MS', () => {
  it('the request waits for the answer for three minutes', () => {
    expect(REQUEST_TIMEOUT_MS).toBe(3 * 60 * 1000);
  });
});

/** fetch, который не отвечает, пока его не прервут сигналом, — как настоящий fetch. */
function hangingFetch(): { fetchMock: Mock<typeof fetch>; signal: () => AbortSignal | null | undefined } {
  let signal: AbortSignal | null | undefined;
  const fetchMock = vi.fn<typeof fetch>(
    (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        signal = init?.signal;
        const abort = (): void => reject(new DOMException('The operation was aborted.', 'AbortError'));
        if (init?.signal?.aborted) {
          abort();
          return;
        }
        init?.signal?.addEventListener('abort', abort);
      }),
  );
  return { fetchMock, signal: () => signal };
}

describe('withRequestTimeout', () => {
  it('returns the response and releases the timer when the request completes in time', async () => {
    vi.useFakeTimers();
    const response = new Response('{}');
    const fetchMock = vi.fn<typeof fetch>(async () => response);
    const wrapped = withRequestTimeout(fetchMock, 1000);

    const pending = wrapped('http://app.test/api/auth/session');
    expect(vi.getTimerCount()).toBe(1);
    await expect(pending).resolves.toBe(response);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('aborts a request that does not answer within the timeout', async () => {
    vi.useFakeTimers();
    const { fetchMock, signal } = hangingFetch();
    const wrapped = withRequestTimeout(fetchMock, 1000);

    const pending = wrapped('http://app.test/api/auth/login', { method: 'POST' });
    const rejection = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(999);
    expect(signal()?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await rejection;
    expect(signal()?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('POST');
  });

  it('keeps the abort signal passed with the request', async () => {
    vi.useFakeTimers();
    const { fetchMock, signal } = hangingFetch();
    const wrapped = withRequestTimeout(fetchMock, 1000);
    const outer = new AbortController();

    const pending = wrapped('http://app.test/api/auth/session', { signal: outer.signal });
    const rejection = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(0);
    expect(signal()?.aborted).toBe(false);
    outer.abort();
    await rejection;
    expect(signal()?.aborted).toBe(true);
    // Запрос завершён: таймер таймаута очищен.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a request with an already aborted signal is aborted from the start', async () => {
    vi.useFakeTimers();
    const { fetchMock, signal } = hangingFetch();
    const wrapped = withRequestTimeout(fetchMock, 1000);
    const outer = new AbortController();
    outer.abort();

    const pending = wrapped('http://app.test/api/auth/session', { signal: outer.signal });
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(signal()?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** fetch, который складывает запросы в список и отвечает ответом route. */
function recordingFetch(route: () => Response | 'offline'): { fetchMock: Mock<typeof fetch>; requests: Request[] } {
  const requests: Request[] = [];
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const request = new Request(input, init);
    requests.push(request);
    const response = route();
    if (response === 'offline') {
      throw new TypeError('Failed to fetch');
    }
    return response;
  });
  return { fetchMock, requests };
}

async function bodyText(request: Request | undefined): Promise<string> {
  return request === undefined ? '' : new Response(request.body).text();
}

describe('requestJson', () => {
  it('sends the method, the JSON body and the session token', async () => {
    const { fetchMock, requests } = recordingFetch(() => json(200, { ok: true }));

    const result = await requestJson(fetchMock, 'http://app.test/api/auth/login', {
      method: 'POST',
      body: { email: 'alice@example.test', password: 'secret-1' },
      token: 'token-1',
    });

    expect(result).toEqual({ ok: true, status: 200, body: { ok: true } });
    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request?.method).toBe('POST');
    expect(request?.url).toBe('http://app.test/api/auth/login');
    expect(request?.headers.get('Authorization')).toBe('Bearer token-1');
    expect(request?.headers.get('Content-Type')).toBe('application/json');
    expect(await bodyText(request)).toBe(JSON.stringify({ email: 'alice@example.test', password: 'secret-1' }));
  });

  it('without options it is a GET without a body and without Content-Type', async () => {
    const { fetchMock, requests } = recordingFetch(() => json(200, {}));

    await requestJson(fetchMock, 'http://app.test/api/auth/recover');

    const [request] = requests;
    expect(request?.method).toBe('GET');
    expect(request?.headers.has('Content-Type')).toBe(false);
    expect(request?.headers.has('Authorization')).toBe(false);
    expect(await bodyText(request)).toBe('');
  });

  it('an empty answer (204) is ok with a null body', async () => {
    const { fetchMock } = recordingFetch(() => new Response(null, { status: 204 }));

    expect(await requestJson(fetchMock, 'http://app.test/api/auth/logout', { method: 'POST', token: 'token-1' })).toEqual({
      ok: true,
      status: 204,
      body: null,
    });
  });

  it('an error answer with a code → failure with the server code and message; not a network failure', async () => {
    const { fetchMock } = recordingFetch(() =>
      json(400, { code: 'invalid_credentials', message: 'Invalid login credentials' }),
    );

    const result = await requestJson(fetchMock, 'http://app.test/api/auth/login', { method: 'POST' });

    expect(result).toEqual({
      ok: false,
      status: 400,
      error: { code: 'invalid_credentials', message: 'Invalid login credentials', network: false, status: 400 },
    });
  });

  it('an error answer without a code → failure with a null code and the text as the message', async () => {
    const { fetchMock } = recordingFetch(() => new Response('Internal Server Error', { status: 500 }));

    expect(await requestJson(fetchMock, 'http://app.test/api/auth/login')).toEqual({
      ok: false,
      status: 500,
      error: { code: null, message: 'Internal Server Error', network: false, status: 500 },
    });
  });

  it('no network → failure with network: true and no status', async () => {
    const { fetchMock } = recordingFetch(() => 'offline');

    expect(await requestJson(fetchMock, 'http://app.test/api/auth/login')).toEqual({
      ok: false,
      status: null,
      error: { code: null, message: 'Failed to fetch', network: true },
    });
  });

  it('a request without an answer ends with a network failure after the timeout', async () => {
    vi.useFakeTimers();
    const { fetchMock } = hangingFetch();

    const pending = requestJson(fetchMock, 'http://app.test/api/auth/login', { method: 'POST', timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(999);
    const settledEarly = await Promise.race([pending.then(() => true), Promise.resolve(false)]);
    expect(settledEarly).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    // Тот же вид неудачи, что при отсутствии сети: приложение покажет «Нет соединения с сервером».
    expect(await pending).toEqual({ ok: false, status: null, error: { code: null, message: expect.any(String), network: true } });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('an HTML body (<!DOCTYPE html>) gives message: null and the response status', async () => {
    const { fetchMock } = recordingFetch(() => new Response('<!DOCTYPE html><html><body>Not Found</body></html>', { status: 404 }));

    expect(await requestJson(fetchMock, 'http://app.test/api/auth/login')).toEqual({
      ok: false,
      status: 404,
      error: { code: null, message: null, network: false, status: 404 },
    });
  });

  it('200 with an HTML body (not JSON) → failure with the not_api_response code and status', async () => {
    const { fetchMock } = recordingFetch(() =>
      new Response('<html><body>Требуется подтверждение</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      }),
    );

    const result = await requestJson(fetchMock, 'http://app.test/api/auth/session');

    expect(result).toEqual({
      ok: false,
      status: 200,
      error: { code: 'not_api_response', message: null, network: false, status: 200 },
    });
  });

  it('200 with an empty body (like 204) → ok with null body', async () => {
    const { fetchMock } = recordingFetch(() => new Response('', { status: 200 }));

    expect(await requestJson(fetchMock, 'http://app.test/api/auth/session')).toEqual({
      ok: true,
      status: 200,
      body: null,
    });
  });
});
