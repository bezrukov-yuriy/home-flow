// @vitest-environment node
// Реализация на настоящем @supabase/supabase-js с подменённым fetch: запросы к PostgREST
// перехватываются, ответы сервера задаёт тест, сеть не используется.
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildConfigObject } from '../domain/config';
import { createSupabaseCloudConfigService } from './cloudConfigService';

const PROJECT = 'https://stub.supabase.co';
const NOW = new Date(2026, 11, 22, 12, 0, 0);
const CONFIG = buildConfigObject(new Map([['day-schedule', '[]'], ['todo-list', '[{"check":false,"title":"Первая"}']]), NOW);

interface StubRequest {
  readonly method: string;
  readonly url: string;
  readonly body: string;
}

type Route = (request: StubRequest) => Response | 'offline';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** Клиент с подменённым fetch: route возвращает ответ сервера или 'offline' — сеть недоступна. */
function createStub(route: Route): { client: SupabaseClient; requests: StubRequest[] } {
  const requests: StubRequest[] = [];
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const request: StubRequest = {
      method: init?.method ?? 'GET',
      url: url.pathname + url.search,
      body: typeof init?.body === 'string' ? init.body : '',
    };
    requests.push(request);
    const response = route(request);
    if (response === 'offline') {
      throw new TypeError('Failed to fetch');
    }
    return response;
  });
  const client: SupabaseClient = createClient(PROJECT, 'anon-key', {
    global: { fetch: fetchMock },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return { client, requests };
}

describe('createSupabaseCloudConfigService', () => {
  const clients: SupabaseClient[] = [];

  function stub(route: Route): { client: SupabaseClient; requests: StubRequest[] } {
    const stubbed = createStub(route);
    clients.push(stubbed.client);
    return stubbed;
  }

  afterEach(() => {
    for (const client of clients.splice(0)) {
      client.auth.dispose();
    }
  });

  it('fetchUserConfig(): reads the row of the user and returns the stored config', async () => {
    const config = buildConfigObject(new Map([['day-schedule', '[]']]), NOW);
    const { client, requests } = stub(() => json(200, [{ config, updated_at: '2026-12-22T10:00:00.000Z' }]));

    const result = await createSupabaseCloudConfigService(client).fetchUserConfig('user-alice');

    expect(result).toEqual({ ok: true, config, updatedAt: '2026-12-22T10:00:00.000Z' });
    expect(requests[0]?.method).toBe('GET');
    expect(requests[0]?.url).toContain('/rest/v1/user_configs');
    expect(requests[0]?.url).toContain('user_id=eq.user-alice');
    expect(requests[0]?.url).toContain('select=config');
  });

  it('fetchUserConfig(): no row yet → null config and no update moment', async () => {
    const { client } = stub(() => json(200, []));

    expect(await createSupabaseCloudConfigService(client).fetchUserConfig('user-alice')).toEqual({
      ok: true,
      config: null,
      updatedAt: null,
    });
  });

  it('fetchUserConfig(): a rejected request → failure with the Postgres code; not a network failure', async () => {
    const { client } = stub(() =>
      json(401, { code: '42501', message: 'permission denied for table user_configs', details: null, hint: null }),
    );

    const result = await createSupabaseCloudConfigService(client).fetchUserConfig('user-alice');

    expect(result).toEqual({
      ok: false,
      error: { code: '42501', message: 'permission denied for table user_configs', network: false },
    });
  });

  it('fetchUserConfig(): no network → network failure, after the retries of the client itself', async () => {
    // GET клиент повторяет три раза с нарастающей задержкой (около 7 секунд): время ускорено.
    vi.useFakeTimers();
    try {
      const { client, requests } = stub(() => 'offline');

      const pending = createSupabaseCloudConfigService(client).fetchUserConfig('user-alice');
      await vi.advanceTimersByTimeAsync(10_000);
      const result = await pending;

      expect(result.ok ? null : result.error.network).toBe(true);
      expect(result.ok ? '' : result.error.message).toContain('Failed to fetch');
      expect(requests.length).toBeGreaterThan(0);
    }
    finally {
      vi.useRealTimers();
    }
  });

  it('saveUserConfig(): upserts the config under the user id', async () => {
    const { client, requests } = stub(() => json(201, []));

    expect(await createSupabaseCloudConfigService(client).saveUserConfig('user-alice', CONFIG)).toEqual({ ok: true });

    expect(requests[0]?.method).toBe('POST');
    expect(requests[0]?.url).toContain('/rest/v1/user_configs');
    expect(requests[0]?.url).toContain('on_conflict=user_id');
    expect(JSON.parse(requests[0]?.body ?? '{}')).toEqual({ user_id: 'user-alice', config: CONFIG });
  });

  it('saveUserConfig(): a rejected request → failure', async () => {
    const { client } = stub(() => json(403, { code: '42501', message: 'new row violates row-level security policy', details: null, hint: null }));

    const result = await createSupabaseCloudConfigService(client).saveUserConfig('user-alice', CONFIG);

    expect(result).toEqual({
      ok: false,
      error: { code: '42501', message: 'new row violates row-level security policy', network: false },
    });
  });

  it('saveUserConfig(): no network → network failure', async () => {
    const { client } = stub(() => 'offline');

    const result = await createSupabaseCloudConfigService(client).saveUserConfig('user-alice', CONFIG);

    expect(result.ok ? null : result.error.network).toBe(true);
  });
});
