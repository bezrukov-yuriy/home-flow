// @vitest-environment node
// Реализация на настоящем @supabase/supabase-js с подменённым fetch: запросы перехватываются,
// ответы сервера задаёт тест, сеть не используется.
import { createClient } from '@supabase/supabase-js';
import type { AuthChangeEvent, Session, SupabaseClient, User } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTH_MESSAGES, authErrorMessage } from '../domain/auth';
import type { AuthEvent, ServiceError, ServiceFailure, ServiceSuccess } from '../domain/types';
import { createSupabaseAuthService, toAuthEvent } from './authService';

const PROJECT = 'https://stub.supabase.co';
const ALICE: User = {
  id: 'user-alice',
  app_metadata: {},
  user_metadata: {},
  aud: 'authenticated',
  created_at: '2026-12-22T09:00:00.000Z',
  email: 'alice@example.test',
};
const ALICE_PUBLIC = { id: 'user-alice', email: 'alice@example.test' };

/** Ответ сервера с сессией — как у эндпоинта входа. */
function sessionOf(user: User): Record<string, unknown> {
  const encode = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');
  const accessToken = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, role: 'authenticated', exp: 4102444800 })}.signature`;
  return {
    access_token: accessToken,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: 4102444800,
    refresh_token: `refresh-${user.id}`,
    user,
  };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** Ошибка неудачного результата; тест падает, если результат успешен. */
function failureOf(result: ServiceSuccess | ServiceFailure): ServiceError {
  if (result.ok) {
    throw new Error('ожидалась неудача');
  }
  return result.error;
}

interface StubRequest {
  readonly method: string;
  /** Путь с параметрами адреса. */
  readonly path: string;
  /** Путь без параметров адреса. */
  readonly pathname: string;
  readonly body: string;
}

type Route = (request: StubRequest) => Response | 'offline';

/** Клиент с подменённым fetch: route возвращает ответ сервера или 'offline' — сеть недоступна. */
function createStub(route: Route): { client: SupabaseClient; requests: StubRequest[] } {
  const requests: StubRequest[] = [];
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const request: StubRequest = {
      method: init?.method ?? 'GET',
      path: url.pathname + url.search,
      pathname: url.pathname,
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

/** Даёт отложенным событиям SDK (INITIAL_SESSION) сработать. */
function settle(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });
}

describe('toAuthEvent', () => {
  const session: Session = { access_token: 'token', refresh_token: 'refresh', expires_in: 3600, token_type: 'bearer', user: ALICE };
  const cases: readonly (readonly [AuthChangeEvent, AuthEvent | null])[] = [
    ['INITIAL_SESSION', { type: 'signed-in', user: ALICE_PUBLIC }],
    ['SIGNED_IN', { type: 'signed-in', user: ALICE_PUBLIC }],
    ['SIGNED_OUT', { type: 'signed-out', user: null }],
    ['PASSWORD_RECOVERY', { type: 'password-recovery', user: ALICE_PUBLIC }],
    ['TOKEN_REFRESHED', { type: 'token-refreshed', user: ALICE_PUBLIC }],
    ['USER_UPDATED', { type: 'token-refreshed', user: ALICE_PUBLIC }],
  ];

  it.each(cases)('%s', (event, expected) => {
    expect(toAuthEvent(event, session)).toEqual(expected);
  });

  it('events without a user and unknown events are dropped', () => {
    expect(toAuthEvent('INITIAL_SESSION', null)).toBeNull();
    expect(toAuthEvent('SIGNED_IN', null)).toBeNull();
    expect(toAuthEvent('MFA_CHALLENGE_VERIFIED', session)).toBeNull();
  });

  it('a user without an email gets an empty one', () => {
    expect(toAuthEvent('SIGNED_IN', { ...session, user: { ...ALICE, email: undefined } })).toEqual({
      type: 'signed-in',
      user: { id: 'user-alice', email: '' },
    });
  });
});

describe('createSupabaseAuthService', () => {
  const clients: SupabaseClient[] = [];

  /** Клиент с заглушкой: путь с параметрами адреса или без них ведёт к своему ответу; незнакомый путь — ошибка теста. */
  function stub(routes: Readonly<Record<string, () => Response | 'offline'>>): { client: SupabaseClient; requests: StubRequest[] } {
    const stubbed = createStub((request) => {
      const handler = routes[request.path] ?? routes[request.pathname];
      if (handler === undefined) {
        throw new Error(`нет заглушки для ${request.method} ${request.path}`);
      }
      return handler();
    });
    clients.push(stubbed.client);
    return stubbed;
  }

  afterEach(() => {
    for (const client of clients.splice(0)) {
      client.auth.dispose();
    }
  });

  it('getSession(): no session → null', async () => {
    const { client } = stub({});
    expect(await createSupabaseAuthService(client).getSession()).toBeNull();
  });

  it('signIn(): posts the credentials and the session user is returned afterwards', async () => {
    const { client, requests } = stub({ '/auth/v1/token?grant_type=password': () => json(200, sessionOf(ALICE)) });
    const service = createSupabaseAuthService(client);

    expect(await service.signIn('alice@example.test', 'secret-1')).toEqual({ ok: true });
    expect(requests[0]?.method).toBe('POST');
    expect(JSON.parse(requests[0]?.body ?? '{}')).toMatchObject({ email: 'alice@example.test', password: 'secret-1' });
    expect(await service.getSession()).toEqual(ALICE_PUBLIC);
  });

  it('signIn(): wrong credentials → failure with the server code and message, translated by the domain', async () => {
    const { client } = stub({
      '/auth/v1/token?grant_type=password': () =>
        json(400, { error_code: 'invalid_credentials', error: 'Invalid login credentials' }),
    });

    const result = await createSupabaseAuthService(client).signIn('alice@example.test', 'wrong-1');

    expect(result).toEqual({
      ok: false,
      error: { code: 'invalid_credentials', message: 'Invalid login credentials', network: false },
    });
    expect(authErrorMessage(failureOf(result))).toBe(AUTH_MESSAGES.invalidCredentials);
  });

  it('signIn(): no network → network failure', async () => {
    const { client } = stub({ '/auth/v1/token?grant_type=password': () => 'offline' });

    const result = await createSupabaseAuthService(client).signIn('alice@example.test', 'secret-1');

    expect(failureOf(result).network).toBe(true);
  });

  it('signIn(): a server error is not a network failure', async () => {
    const { client } = stub({
      '/auth/v1/token?grant_type=password': () => new Response('Internal Server Error', { status: 500 }),
    });

    const result = await createSupabaseAuthService(client).signIn('alice@example.test', 'secret-1');

    expect(failureOf(result).network).toBe(false);
  });

  it('signUp(): a user without a session needs to confirm the email', async () => {
    const { client, requests } = stub({ '/auth/v1/signup': () => json(200, { user: ALICE, session: null }) });

    expect(await createSupabaseAuthService(client).signUp('alice@example.test', 'secret-1')).toEqual({
      ok: true,
      needsConfirmation: true,
    });
    expect(requests[0]?.method).toBe('POST');
    expect(JSON.parse(requests[0]?.body ?? '{}')).toMatchObject({ email: 'alice@example.test', password: 'secret-1' });
  });

  it('signUp(): a user with a session is signed in at once', async () => {
    const { client } = stub({ '/auth/v1/signup': () => json(200, sessionOf(ALICE)) });

    expect(await createSupabaseAuthService(client).signUp('alice@example.test', 'secret-1')).toEqual({
      ok: true,
      needsConfirmation: false,
    });
  });

  it('signUp(): success with no identities is an already registered email', async () => {
    const obfuscated: User = { ...ALICE, identities: [] };
    const { client } = stub({ '/auth/v1/signup': () => json(200, { user: obfuscated, session: null }) });

    const result = await createSupabaseAuthService(client).signUp('alice@example.test', 'secret-1');

    expect(result).toEqual({ ok: false, error: { code: 'user_already_exists', message: null, network: false } });
    expect(authErrorMessage(failureOf(result))).toBe(AUTH_MESSAGES.userExists);
  });

  it('signUp(): the server rejects the email → failure with its code', async () => {
    const { client } = stub({
      '/auth/v1/signup': () => json(422, { error_code: 'user_already_exists', error: 'User already registered' }),
    });

    const result = await createSupabaseAuthService(client).signUp('alice@example.test', 'secret-1');

    expect(result).toEqual({
      ok: false,
      error: { code: 'user_already_exists', message: 'User already registered', network: false },
    });
  });

  it('signUp(): a short password is reported with the server code', async () => {
    const { client } = stub({
      '/auth/v1/signup': () => json(422, { error_code: 'weak_password', error: 'Password should be at least 6 characters' }),
    });

    const result = await createSupabaseAuthService(client).signUp('alice@example.test', '123');

    expect(authErrorMessage(failureOf(result))).toBe(AUTH_MESSAGES.passwordTooShort);
  });

  it('signOut(): with a session posts to logout and resolves even when the server refuses', async () => {
    const ok = stub({
      '/auth/v1/token?grant_type=password': () => json(200, sessionOf(ALICE)),
      '/auth/v1/logout?scope=global': () => new Response(null, { status: 204 }),
    });
    const service = createSupabaseAuthService(ok.client);
    await service.signIn('alice@example.test', 'secret-1');

    await service.signOut();

    expect(ok.requests.at(-1)?.method).toBe('POST');
    expect(ok.requests.at(-1)?.path.startsWith('/auth/v1/logout')).toBe(true);
    expect(await service.getSession()).toBeNull();

    const failing = stub({
      '/auth/v1/token?grant_type=password': () => json(200, sessionOf(ALICE)),
      '/auth/v1/logout?scope=global': () => json(500, { error: 'oops' }),
    });
    const failingService = createSupabaseAuthService(failing.client);
    await failingService.signIn('alice@example.test', 'secret-1');
    await expect(failingService.signOut()).resolves.toBeUndefined();
    // Сервер отказал — сессия всё равно убрана из браузера, чтобы вход не восстановился сам.
    expect(await failingService.getSession()).toBeNull();
  });

  it('signOut(): no network — the session still leaves the browser; the second request is local', async () => {
    const offline = stub({
      '/auth/v1/token?grant_type=password': () => json(200, sessionOf(ALICE)),
      '/auth/v1/logout': () => 'offline',
    });
    const service = createSupabaseAuthService(offline.client);
    await service.signIn('alice@example.test', 'secret-1');
    expect(await service.getSession()).toEqual(ALICE_PUBLIC);

    await service.signOut();

    expect(await service.getSession()).toBeNull();
    expect(offline.requests.filter((request) => request.pathname === '/auth/v1/logout').map((request) => request.path)).toEqual([
      '/auth/v1/logout?scope=global',
      '/auth/v1/logout?scope=local',
    ]);
  });

  it('resetPasswordForEmail(): posts the address and the return address of the application', async () => {
    const { client, requests } = stub({
      '/auth/v1/recover': () => json(200, { ok: true }),
    });

    const result = await createSupabaseAuthService(client).resetPasswordForEmail('alice@example.test', 'http://localhost:4173/');

    expect(result).toEqual({ ok: true });
    expect(requests[0]?.method).toBe('POST');
    expect(requests[0]?.path.startsWith('/auth/v1/recover')).toBe(true);
    expect(requests[0]?.body).toContain('alice@example.test');
    // Адрес возврата SDK передаёт серверу — параметром адреса запроса.
    expect(decodeURIComponent(requests[0]?.path ?? '')).toContain('redirect_to=http://localhost:4173/');
  });

  it('resetPasswordForEmail(): failure with the server code', async () => {
    const { client } = stub({
      '/auth/v1/recover': () =>
        json(429, {
          error_code: 'over_request_rate_limit',
          error: 'For security purposes, you can only request this once every 60 seconds',
        }),
    });

    const result = await createSupabaseAuthService(client).resetPasswordForEmail('alice@example.test', 'http://localhost:4173/');

    expect(authErrorMessage(failureOf(result))).toBe(AUTH_MESSAGES.rateLimited);
  });

  it('updatePassword(): with a session puts the new password; success and failure', async () => {
    const ok = stub({
      '/auth/v1/token?grant_type=password': () => json(200, sessionOf(ALICE)),
      '/auth/v1/user': () => json(200, { user: ALICE }),
    });
    const service = createSupabaseAuthService(ok.client);
    await service.signIn('alice@example.test', 'secret-1');

    expect(await service.updatePassword('new-secret-1')).toEqual({ ok: true });

    const update = ok.requests.find((request) => request.method === 'PUT');
    expect(update?.path.startsWith('/auth/v1/user')).toBe(true);
    expect(JSON.parse(update?.body ?? '{}')).toMatchObject({ password: 'new-secret-1' });

    const failing = stub({
      '/auth/v1/token?grant_type=password': () => json(200, sessionOf(ALICE)),
      '/auth/v1/user': () => json(422, { error_code: 'weak_password', error: 'Password should be at least 6 characters' }),
    });
    const failingService = createSupabaseAuthService(failing.client);
    await failingService.signIn('alice@example.test', 'secret-1');
    const result = await failingService.updatePassword('123');
    expect(authErrorMessage(failureOf(result))).toBe(AUTH_MESSAGES.passwordTooShort);
  });

  it('updatePassword(): without a session the SDK refuses before any request', async () => {
    const { client, requests } = stub({});

    const result = await createSupabaseAuthService(client).updatePassword('new-secret-1');

    expect(failureOf(result).network).toBe(false);
    expect(requests).toHaveLength(0);
  });

  it('onAuthStateChange(): sign-in and sign-out arrive as application events; unsubscribe stops them', async () => {
    const { client } = stub({
      '/auth/v1/token?grant_type=password': () => json(200, sessionOf(ALICE)),
      '/auth/v1/logout?scope=global': () => new Response(null, { status: 204 }),
    });
    const service = createSupabaseAuthService(client);
    const events: AuthEvent[] = [];
    const stop = service.onAuthStateChange((event) => {
      events.push(event);
    });
    await settle();
    // Сессии нет — INITIAL_SESSION приложению не передаётся.
    expect(events).toEqual([]);

    await service.signIn('alice@example.test', 'secret-1');
    await service.signOut();

    expect(events).toEqual([
      { type: 'signed-in', user: ALICE_PUBLIC },
      { type: 'signed-out', user: null },
    ]);

    stop();
    await service.signIn('alice@example.test', 'secret-1');
    expect(events).toHaveLength(2);
  });
});
