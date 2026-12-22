// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Mock } from 'vitest';
import { REQUEST_TIMEOUT_MS, createSupabaseClient, readSupabaseSettings, withRequestTimeout } from './supabaseClient';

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

describe('readSupabaseSettings', () => {
  it('without variables the settings of the home-flow project are used', () => {
    const settings = readSupabaseSettings({});

    expect(settings.url).toBe('https://othrgtwctiqpajoevqxn.supabase.co');
    expect(settings.anonKey).not.toBe('');
  });

  it('variables override the defaults', () => {
    const settings = readSupabaseSettings({
      VITE_SUPABASE_URL: 'https://other.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'other-key',
    });

    expect(settings).toEqual({ url: 'https://other.supabase.co', anonKey: 'other-key' });
  });

  it('an empty variable counts as unset', () => {
    expect(readSupabaseSettings({ VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' })).toEqual(readSupabaseSettings({}));
  });
});

describe('createSupabaseClient', () => {
  it('binds the client to the project address and signs requests with the public key', async () => {
    const requests: { url: string; apikey: string | null }[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const request = new Request(input, init);
      requests.push({ url: request.url, apikey: request.headers.get('apikey') });
      return new Response(JSON.stringify({ user: null, session: null }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    });
    const client: SupabaseClient = createSupabaseClient(
      { url: 'https://stub.supabase.co', anonKey: 'anon-key' },
      { fetch: fetchMock },
    );

    await client.auth.signInWithPassword({ email: 'user@example.test', password: 'secret-1' });
    client.auth.dispose();

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('https://stub.supabase.co/auth/v1/token?grant_type=password');
    expect(requests[0]?.apikey).toBe('anon-key');
  });

  it('a request without an answer ends with a network error after the timeout', async () => {
    vi.useFakeTimers();
    const { fetchMock } = hangingFetch();
    const client: SupabaseClient = createSupabaseClient(
      { url: 'https://stub.supabase.co', anonKey: 'anon-key' },
      { fetch: fetchMock, timeoutMs: 1000 },
    );

    const pending = client.auth.signInWithPassword({ email: 'user@example.test', password: 'secret-1' });
    await vi.advanceTimersByTimeAsync(999);
    const settledEarly = await Promise.race([pending.then(() => true), Promise.resolve(false)]);
    expect(settledEarly).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const { data, error } = await pending;
    client.auth.dispose();

    // Тот же вид ошибки, что при отсутствии сети: приложение покажет «Нет соединения с сервером».
    expect(data.session).toBeNull();
    expect(isAuthRetryableFetchError(error)).toBe(true);
    expect(error?.status).toBe(0);
  });

  it('with a timeout and no custom fetch the requests go through the standard fetch', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ user: null, session: null }), { status: 400 }));
    vi.stubGlobal('fetch', fetchMock);
    const client: SupabaseClient = createSupabaseClient({ url: 'https://stub.supabase.co', anonKey: 'anon-key' }, { timeoutMs: 1000 });

    await client.auth.signInWithPassword({ email: 'user@example.test', password: 'secret-1' });
    client.auth.dispose();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });
});

describe('withRequestTimeout', () => {
  it('returns the response and releases the timer when the request completes in time', async () => {
    vi.useFakeTimers();
    const response = new Response('{}');
    const fetchMock = vi.fn<typeof fetch>(async () => response);
    const wrapped = withRequestTimeout(fetchMock, 1000);

    const pending = wrapped('https://stub.supabase.co/auth/v1/health');
    expect(vi.getTimerCount()).toBe(1);
    await expect(pending).resolves.toBe(response);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('aborts a request that does not answer within the timeout', async () => {
    vi.useFakeTimers();
    const { fetchMock, signal } = hangingFetch();
    const wrapped = withRequestTimeout(fetchMock, 1000);

    const pending = wrapped('https://stub.supabase.co/auth/v1/health', { method: 'POST' });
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

    const pending = wrapped('https://stub.supabase.co/auth/v1/health', { signal: outer.signal });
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

    const pending = wrapped('https://stub.supabase.co/auth/v1/health', { signal: outer.signal });
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(signal()?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
