// @vitest-environment node
// Реализация на requestJson с подменённым fetch: запросы перехватываются, ответы сервера
// задаёт тест, сеть не используется.
import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { buildConfigObject } from '../domain/config';
import { createHttpCloudConfigService } from './cloudConfigService';
import type { CloudConfigService } from './cloudConfigService';

const API = 'http://app.test/api';
const CONFIG_URL = '/api/users/user-alice/config';
const NOW = new Date(2026, 11, 22, 12, 0, 0);
const CONFIG = buildConfigObject(new Map([['day-schedule', '[]'], ['todo-list', '[{"check":false,"title":"Первая"}']]), NOW);
const UPDATED_AT = '2026-12-22T10:00:00.000Z';

interface StubRequest {
  readonly method: string;
  /** Путь с параметрами адреса. */
  readonly url: string;
  readonly body: string;
  readonly authorization: string | null;
}

type Answer = Response | 'offline';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function createStub(answer: () => Answer, token: () => string | null = () => 'token-alice'): {
  service: CloudConfigService;
  requests: StubRequest[];
  onUnauthorized: ReturnType<typeof vi.fn<() => void>>;
} {
  const requests: StubRequest[] = [];
  const fetchMock: Mock<typeof fetch> = vi.fn(async (input, init) => {
    const request = new Request(input, init);
    requests.push({
      method: request.method,
      url: new URL(request.url).pathname,
      body: await request.text(),
      authorization: request.headers.get('Authorization'),
    });
    const response = answer();
    if (response === 'offline') {
      throw new TypeError('Failed to fetch');
    }
    return response;
  });
  const onUnauthorized = vi.fn<() => void>();
  const service = createHttpCloudConfigService({ fetch: fetchMock, apiUrl: API, token, onUnauthorized });
  return { service, requests, onUnauthorized };
}

describe('createHttpCloudConfigService', () => {
  it('fetchUserConfig(): reads the config of the user with the session token', async () => {
    const { service, requests, onUnauthorized } = createStub(() => json(200, { config: CONFIG, updatedAt: UPDATED_AT }));

    const result = await service.fetchUserConfig('user-alice');

    expect(result).toEqual({ ok: true, config: CONFIG, updatedAt: UPDATED_AT });
    expect(requests[0]?.method).toBe('GET');
    expect(requests[0]?.url).toBe(CONFIG_URL);
    expect(requests[0]?.authorization).toBe('Bearer token-alice');
    expect(requests[0]?.body).toBe('');
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('fetchUserConfig(): no record yet → null config and no update moment', async () => {
    const { service } = createStub(() => json(200, { config: null, updatedAt: null }));

    expect(await service.fetchUserConfig('user-alice')).toEqual({ ok: true, config: null, updatedAt: null });
  });

  it('fetchUserConfig(): a rejected request → failure with the server code; not a network failure', async () => {
    const { service, onUnauthorized } = createStub(() => json(403, { code: 'forbidden', message: 'Access to the resource is forbidden' }));

    const result = await service.fetchUserConfig('user-bob');

    expect(result).toEqual({
      ok: false,
      error: { code: 'forbidden', message: 'Access to the resource is forbidden', network: false, status: 403 },
    });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('fetchUserConfig(): 401 → failure; the session is reported invalid', async () => {
    const { service, onUnauthorized } = createStub(() => json(401, { code: 'invalid_token', message: 'Invalid or expired session token' }));

    const result = await service.fetchUserConfig('user-alice');

    expect(result.ok).toBe(false);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('fetchUserConfig(): no network → network failure; the session is not touched', async () => {
    const { service, onUnauthorized } = createStub(() => 'offline');

    const result = await service.fetchUserConfig('user-alice');

    expect(result.ok ? null : result.error.network).toBe(true);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('saveUserConfig(): puts the config under the user id with the session token', async () => {
    const { service, requests, onUnauthorized } = createStub(() => json(200, { updatedAt: UPDATED_AT }));

    expect(await service.saveUserConfig('user-alice', CONFIG)).toEqual({ ok: true, updatedAt: UPDATED_AT });

    expect(requests[0]?.method).toBe('PUT');
    expect(requests[0]?.url).toBe(CONFIG_URL);
    expect(requests[0]?.authorization).toBe('Bearer token-alice');
    expect(JSON.parse(requests[0]?.body ?? '{}')).toEqual({ config: CONFIG });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('saveUserConfig(): a rejected request → failure; 401 also reports the session invalid', async () => {
    const forbidden = createStub(() => json(413, { code: 'payload_too_large', message: 'Request body is too large' }));
    expect(await forbidden.service.saveUserConfig('user-alice', CONFIG)).toEqual({
      ok: false,
      error: { code: 'payload_too_large', message: 'Request body is too large', network: false, status: 413 },
    });
    expect(forbidden.onUnauthorized).not.toHaveBeenCalled();

    const unauthorized = createStub(() => json(401, { code: 'invalid_token', message: 'Invalid or expired session token' }));
    expect((await unauthorized.service.saveUserConfig('user-alice', CONFIG)).ok).toBe(false);
    expect(unauthorized.onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('saveUserConfig(): no network → network failure', async () => {
    const { service } = createStub(() => 'offline');

    const result = await service.saveUserConfig('user-alice', CONFIG);

    expect(result.ok ? null : result.error.network).toBe(true);
  });

  it('saveUserConfig(): PUT response body without updatedAt → updatedAt is null', async () => {
    const { service } = createStub(() => json(200, {}));

    const result = await service.saveUserConfig('user-alice', CONFIG);

    expect(result).toEqual({ ok: true, updatedAt: null });
  });

  it('saveUserConfig(): PUT response body with non-string updatedAt → updatedAt is null', async () => {
    const { service } = createStub(() => json(200, { updatedAt: 12345 }));

    const result = await service.saveUserConfig('user-alice', CONFIG);

    expect(result).toEqual({ ok: true, updatedAt: null });
  });

  it('the token is taken at the moment of the request; the user id is escaped in the address', async () => {
    let token: string | null = null;
    const { service, requests } = createStub(() => json(200, { config: null, updatedAt: null }), () => token);

    token = 'token-first';
    await service.fetchUserConfig('user-alice');
    token = 'token-second';
    await service.fetchUserConfig('user/алексей');

    expect(requests.map((request) => request.authorization)).toEqual(['Bearer token-first', 'Bearer token-second']);
    expect(requests[1]?.url).toBe(`/api/users/${encodeURIComponent('user/алексей')}/config`);
  });
});
