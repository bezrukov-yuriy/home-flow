// @vitest-environment node
// Реализация на requestJson с подменённым fetch: запросы перехватываются, ответы сервера
// задаёт тест, сеть не используется. Хранилище сессии — Map с методами localStorage.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { AuthEvent, ServiceError, ServiceFailure, ServiceSuccess } from '../domain/types';
import { createHttpAuthService, SESSION_CHECK_RETRY_MS } from './authService';
import type { HttpAuthService, SessionStorage } from './authService';
import type { RecoveryParameters } from './recoveryLink';

const API = 'http://app.test/api';
const KEY = 'home-flow-session';
const SESSION_URL = '/api/auth/session';
const LOGIN_URL = '/api/auth/login';
const LOGOUT_URL = '/api/auth/logout';
const PASSWORD_URL = '/api/auth/password';
const ALICE = { id: 'user-alice', email: 'alice@example.test' };
const TOKEN = 'token-alice';
const NOW = Date.parse('2026-12-25T12:00:00.000Z');
const DAY_MS = 86_400_000;
const SESSION_EXPIRY = new Date(NOW + 30 * DAY_MS).toISOString();

/** Ответ сервера с сессией — как у эндпоинтов входа и регистрации. */
function sessionBody(token: string = TOKEN, user = ALICE): Record<string, unknown> {
  return { token, expiresAt: SESSION_EXPIRY, user };
}

/** Ответ GET /api/auth/session: срок и пользователь, без токена. */
const sessionCheck = (): Response => json(200, { expiresAt: SESSION_EXPIRY, user: ALICE });

const noContent = (): Response => new Response(null, { status: 204 });

const refused = (): Response => json(401, { code: 'invalid_token', message: 'Invalid or expired session token' });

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
  readonly url: string;
  readonly body: string;
  readonly authorization: string | null;
}

/** Ответ по пути запроса; 'offline' — сеть недоступна; обещание — сервер задерживает ответ. */
type Answer = Response | 'offline' | Promise<Response>;

/** Ответ по пути запроса; 'offline' — сеть недоступна. */
type Routes = Readonly<Record<string, () => Answer>>;

/** Хранилище на Map с методами localStorage. */
function createStorage(): SessionStorage & { readonly values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

interface StubOptions {
  /** Параметры восстановления, найденные в адресе страницы при создании сервиса. */
  readonly recovery?: RecoveryParameters;
  readonly now?: () => Date;
}

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
}

/** Промис, который разрешает тест: ответ сервера задерживается. */
function deferred<T>(): Deferred<T> {
  const holder: { resolve?: (value: T) => void } = {};
  const promise = new Promise<T>((resolve) => {
    holder.resolve = resolve;
  });
  return {
    promise,
    resolve(value) {
      holder.resolve?.(value);
    },
  };
}

interface Stub {
  readonly service: HttpAuthService;
  readonly requests: StubRequest[];
  /** Записи хранилища по ключам. */
  readonly stored: Map<string, string>;
}

/**
 * Сервис с заглушкой: путь запроса выбирает ответ из routes. Фоновая проверка сессии
 * без своего пути получает обычный ответ; запрос по незнакомому пути — ошибка теста.
 */
function createStub(routes: Routes, options: StubOptions = {}): Stub {
  const requests: StubRequest[] = [];
  const fetchMock: Mock<typeof fetch> = vi.fn(async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const stubbed: StubRequest = {
      method: request.method,
      url: url.pathname + url.search,
      body: await request.text(),
      authorization: request.headers.get('Authorization'),
    };
    requests.push(stubbed);
    const handler = routes[stubbed.url] ?? (stubbed.url === SESSION_URL ? sessionCheck : undefined);
    if (handler === undefined) {
      throw new Error(`нет заглушки для ${stubbed.method} ${stubbed.url}`);
    }
    const response = await handler();
    if (response === 'offline') {
      throw new TypeError('Failed to fetch');
    }
    return response;
  });
  const storage = createStorage();
  const service = createHttpAuthService({
    fetch: fetchMock,
    storage,
    apiUrl: API,
    storageKey: KEY,
    now: options.now ?? ((): Date => new Date(NOW)),
    recovery: options.recovery ?? null,
  });
  return { service, requests, stored: storage.values };
}

/** Даёт фоновой проверке сессии завершиться. */
function settle(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });
}

/** С фейковыми часами: продвигает время и даёт завершиться запросу, начатому по таймеру. */
async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

/** Сессия, записанная сервисом в хранилище. */
function storedSession(stored: Map<string, string>): Record<string, unknown> {
  const raw = stored.get(KEY);
  if (raw === undefined) {
    throw new Error('сессия не записана в хранилище');
  }
  return JSON.parse(raw) as Record<string, unknown>;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('createHttpAuthService', () => {
  it('getSession(): nothing stored → null, without any request', async () => {
    const { service, requests } = createStub({});

    expect(await service.getSession()).toBeNull();
    expect(service.token()).toBeNull();
    expect(requests).toHaveLength(0);
  });

  it('getSession(): the stored session is returned; an expired or damaged one is removed', async () => {
    let time = NOW;
    const { service, stored } = createStub({}, { now: () => new Date(time) });
    const valid = JSON.stringify({ token: TOKEN, expiresAt: new Date(NOW + DAY_MS).toISOString(), user: ALICE });
    stored.set(KEY, valid);

    expect(await service.getSession()).toEqual(ALICE);
    expect(service.token()).toBe(TOKEN);

    // Срок истёк минуту назад — сессии больше нет.
    time += DAY_MS + 60_000;
    expect(await service.getSession()).toBeNull();
    expect(stored.has(KEY)).toBe(false);

    // Запись без токена или не JSON — не сессия.
    stored.set(KEY, JSON.stringify({ expiresAt: new Date(NOW + DAY_MS).toISOString(), user: ALICE }));
    expect(await service.getSession()).toBeNull();
    stored.set(KEY, 'not json');
    expect(await service.getSession()).toBeNull();
    expect(stored.has(KEY)).toBe(false);
  });

  it('signIn(): posts the credentials, stores the session and emits signed-in', async () => {
    const { service, requests, stored } = createStub({ [LOGIN_URL]: () => json(200, sessionBody()) });
    const events: AuthEvent[] = [];
    service.onAuthStateChange((event) => {
      events.push(event);
    });

    expect(await service.signIn('alice@example.test', 'secret-1')).toEqual({ ok: true });

    const [request] = requests;
    expect(request?.method).toBe('POST');
    expect(request?.url).toBe(LOGIN_URL);
    expect(request?.authorization).toBeNull();
    expect(JSON.parse(request?.body ?? '{}')).toEqual({ email: 'alice@example.test', password: 'secret-1' });
    expect(storedSession(stored)).toEqual(sessionBody());
    expect(await service.getSession()).toEqual(ALICE);
    await settle();
    expect(events).toEqual([{ type: 'signed-in', user: ALICE }]);
  });

  it('signIn(): wrong credentials → failure with the server code; nothing is stored', async () => {
    const { service, stored } = createStub({
      [LOGIN_URL]: () => json(400, { code: 'invalid_credentials', message: 'Invalid login credentials' }),
    });
    const events: AuthEvent[] = [];
    service.onAuthStateChange((event) => {
      events.push(event);
    });

    const result = await service.signIn('alice@example.test', 'wrong-1');

    expect(result).toEqual({
      ok: false,
      error: { code: 'invalid_credentials', message: 'Invalid login credentials', network: false, status: 400 },
    });
    expect(stored.size).toBe(0);
    await settle();
    expect(events).toEqual([]);
  });

  it('signIn(): no network → network failure', async () => {
    const { service } = createStub({ [LOGIN_URL]: () => 'offline' });

    expect(failureOf(await service.signIn('alice@example.test', 'secret-1')).network).toBe(true);
  });

  it('signIn(): a malformed success answer is a failure without a session', async () => {
    const { service, stored } = createStub({ [LOGIN_URL]: () => json(200, { token: TOKEN }) });

    const result = await service.signIn('alice@example.test', 'secret-1');

    expect(result.ok).toBe(false);
    expect(stored.size).toBe(0);
  });

  it('signUp(): stores the session and needs no confirmation', async () => {
    const { service, requests, stored } = createStub({ '/api/auth/signup': () => json(201, sessionBody()) });

    expect(await service.signUp('alice@example.test', 'secret-1')).toEqual({ ok: true, needsConfirmation: false });

    const [request] = requests;
    expect(request?.method).toBe('POST');
    expect(request?.url).toBe('/api/auth/signup');
    expect(JSON.parse(request?.body ?? '{}')).toEqual({ email: 'alice@example.test', password: 'secret-1' });
    expect(storedSession(stored)).toEqual(sessionBody());
    expect(await service.getSession()).toEqual(ALICE);
  });

  it('signUp(): the server refuses → failure with its code', async () => {
    const { service } = createStub({ '/api/auth/signup': () => json(409, { code: 'user_already_exists', message: 'User already registered' }) });

    expect(await service.signUp('alice@example.test', 'secret-1')).toEqual({
      ok: false,
      error: { code: 'user_already_exists', message: 'User already registered', network: false, status: 409 },
    });
  });

  it('signOut(): removes the session and emits signed-out, then posts logout with the former token', async () => {
    const { service, requests, stored } = createStub({ [LOGIN_URL]: () => json(200, sessionBody()), [LOGOUT_URL]: noContent });
    const events: AuthEvent[] = [];
    service.onAuthStateChange((event) => {
      events.push(event);
    });
    await service.signIn('alice@example.test', 'secret-1');

    await service.signOut();

    expect(await service.getSession()).toBeNull();
    expect(service.token()).toBeNull();
    expect(stored.has(KEY)).toBe(false);
    const logout = requests.find((request) => request.url === LOGOUT_URL);
    expect(logout?.method).toBe('POST');
    // Запрос выходит с прежним токеном — сессия отзывается и на сервере.
    expect(logout?.authorization).toBe(`Bearer ${TOKEN}`);
    await settle();
    expect(events).toEqual([
      { type: 'signed-in', user: ALICE },
      { type: 'signed-out', user: null, reason: 'sign-out' },
    ]);
  });

  it('signOut(): the server refuses or the network is down — the session still leaves the browser', async () => {
    for (const answer of [(): Answer => json(500, { code: 'internal' }), (): Answer => 'offline']) {
      const { service } = createStub({ [LOGIN_URL]: () => json(200, sessionBody()), [LOGOUT_URL]: answer });
      await service.signIn('alice@example.test', 'secret-1');

      await expect(service.signOut()).resolves.toBeUndefined();

      expect(await service.getSession()).toBeNull();
    }
  });

  it('signOut(): without a session nothing is requested and no event is emitted', async () => {
    const { service, requests } = createStub({ [LOGOUT_URL]: noContent });
    const events: AuthEvent[] = [];
    service.onAuthStateChange((event) => {
      events.push(event);
    });

    await service.signOut();

    expect(requests).toHaveLength(0);
    expect(events).toEqual([]);
  });

  it('resetPasswordForEmail(): posts the address and the return address of the application', async () => {
    const { service, requests } = createStub({ '/api/auth/recover': () => json(200, {}) });

    const result = await service.resetPasswordForEmail('alice@example.test', 'http://localhost:4173/');

    expect(result).toEqual({ ok: true });
    const [request] = requests;
    expect(request?.method).toBe('POST');
    expect(request?.url).toBe('/api/auth/recover');
    expect(request?.authorization).toBeNull();
    expect(JSON.parse(request?.body ?? '{}')).toEqual({ email: 'alice@example.test', redirectTo: 'http://localhost:4173/' });
  });

  it('resetPasswordForEmail(): failure with the server code, translated by the domain', async () => {
    const { service } = createStub({
      '/api/auth/recover': () => json(400, { code: 'invalid_redirect_to', message: 'Redirect URL is not allowed' }),
    });

    const result = await service.resetPasswordForEmail('alice@example.test', 'https://evil.example/');

    expect(result).toEqual({
      ok: false,
      error: { code: 'invalid_redirect_to', message: 'Redirect URL is not allowed', network: false, status: 400 },
    });
  });

  it('resetPasswordForEmail(): no network → network failure', async () => {
    const { service } = createStub({ '/api/auth/recover': () => 'offline' });

    expect(failureOf(await service.resetPasswordForEmail('alice@example.test', 'http://localhost:4173/')).network).toBe(true);
  });

  it('updatePassword(): puts the new password with the session token', async () => {
    const { service, requests } = createStub({ [LOGIN_URL]: () => json(200, sessionBody()), [PASSWORD_URL]: noContent });
    await service.signIn('alice@example.test', 'secret-1');

    expect(await service.updatePassword('new-secret-1')).toEqual({ ok: true });

    const update = requests.find((request) => request.url === PASSWORD_URL);
    expect(update?.method).toBe('PUT');
    expect(update?.authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(update?.body ?? '{}')).toEqual({ password: 'new-secret-1' });
  });

  it('updatePassword(): the server refuses → failure with its code; the session stays', async () => {
    const { service } = createStub({
      [LOGIN_URL]: () => json(200, sessionBody()),
      [PASSWORD_URL]: () => json(422, { code: 'weak_password', message: 'Password should be at least 6 characters' }),
    });
    await service.signIn('alice@example.test', 'secret-1');

    const result = await service.updatePassword('123');

    expect(result).toEqual({
      ok: false,
      error: { code: 'weak_password', message: 'Password should be at least 6 characters', network: false, status: 422 },
    });
    expect(await service.getSession()).toEqual(ALICE);
  });

  it('updatePassword(): 401 → the session is removed and signed-out is emitted', async () => {
    const { service, stored } = createStub({ [LOGIN_URL]: () => json(200, sessionBody()), [PASSWORD_URL]: refused });
    const events: AuthEvent[] = [];
    service.onAuthStateChange((event) => {
      events.push(event);
    });
    await service.signIn('alice@example.test', 'secret-1');
    await settle();

    const result = await service.updatePassword('new-secret-1');

    expect(failureOf(result).code).toBe('invalid_token');
    expect(stored.has(KEY)).toBe(false);
    expect(await service.getSession()).toBeNull();
    expect(events).toEqual([
      { type: 'signed-in', user: ALICE },
      { type: 'signed-out', user: null, reason: 'rejected' },
    ]);
  });

  it('updatePassword(): without a session the request goes without a token and no event is emitted', async () => {
    const { service, requests } = createStub({ [PASSWORD_URL]: refused });
    const events: AuthEvent[] = [];
    service.onAuthStateChange((event) => {
      events.push(event);
    });

    const result = await service.updatePassword('new-secret-1');

    expect(failureOf(result).code).toBe('invalid_token');
    expect(requests[0]?.authorization).toBeNull();
    await settle();
    expect(events).toEqual([]);
  });

  it('onAuthStateChange(): the first subscription starts a background session check; 200 updates the expiry', async () => {
    const { service, requests, stored } = createStub({ [SESSION_URL]: () => json(200, { expiresAt: SESSION_EXPIRY, user: ALICE }) });
    stored.set(KEY, JSON.stringify({ token: TOKEN, expiresAt: new Date(NOW + 10 * DAY_MS).toISOString(), user: ALICE }));

    service.onAuthStateChange(() => undefined);
    service.onAuthStateChange(() => undefined);
    await settle();

    expect(requests).toHaveLength(1);
    expect(requests[0]?.method).toBe('GET');
    expect(requests[0]?.url).toBe(SESSION_URL);
    expect(requests[0]?.authorization).toBe(`Bearer ${TOKEN}`);
    expect(storedSession(stored)).toEqual({ token: TOKEN, expiresAt: SESSION_EXPIRY, user: ALICE });
  });

  it('onAuthStateChange(): 401 at the background check → the session is removed and signed-out is emitted once', async () => {
    const { service, stored } = createStub({ [SESSION_URL]: refused });
    stored.set(KEY, JSON.stringify({ token: TOKEN, expiresAt: SESSION_EXPIRY, user: ALICE }));
    const events: AuthEvent[] = [];
    const late: AuthEvent[] = [];
    service.onAuthStateChange((event) => {
      events.push(event);
    });
    service.onAuthStateChange((event) => {
      late.push(event);
    });

    await settle();

    expect(stored.has(KEY)).toBe(false);
    expect(await service.getSession()).toBeNull();
    expect(events).toEqual([{ type: 'signed-out', user: null, reason: 'rejected' }]);
    expect(late).toEqual([{ type: 'signed-out', user: null, reason: 'rejected' }]);
  });

  describe('the server is unavailable at the background check', () => {
    /** Сессия, сохранённая до запуска, — вход был выполнен раньше. */
    function storeSession(): string {
      return JSON.stringify({ token: TOKEN, expiresAt: SESSION_EXPIRY, user: ALICE });
    }

    beforeEach(() => {
      vi.useFakeTimers();
    });

    it('the repeat waits exactly 30 seconds', () => {
      expect(SESSION_CHECK_RETRY_MS).toBe(30_000);
    });

    it('no network: the session stays and the check is repeated until the server answers', async () => {
      let online = false;
      const { service, requests, stored } = createStub({ [SESSION_URL]: () => (online ? sessionCheck() : 'offline') });
      stored.set(KEY, JSON.stringify({ token: TOKEN, expiresAt: new Date(NOW + 10 * DAY_MS).toISOString(), user: ALICE }));
      const events: AuthEvent[] = [];
      service.onAuthStateChange((event) => {
        events.push(event);
      });
      await advance(0);

      // Первая проверка неудачна: сессия не тронута, событий нет.
      expect(requests).toHaveLength(1);
      expect(events).toEqual([{ type: 'server-unavailable', user: ALICE }]);
      expect(storedSession(stored).expiresAt).toBe(new Date(NOW + 10 * DAY_MS).toISOString());

      // Повтор — ровно через 30 секунд, не раньше, и с тем же токеном.
      await advance(SESSION_CHECK_RETRY_MS - 1);
      expect(requests).toHaveLength(1);
      await advance(1);
      expect(requests).toHaveLength(2);
      expect(requests[1]?.url).toBe(SESSION_URL);
      expect(requests[1]?.authorization).toBe(`Bearer ${TOKEN}`);

      // Сервер всё ещё недоступен — проверка повторяется дальше.
      await advance(SESSION_CHECK_RETRY_MS);
      expect(requests).toHaveLength(3);

      // Сервер ответил: срок уточнён, подписанты узнали, что он снова на связи.
      online = true;
      await advance(SESSION_CHECK_RETRY_MS);
      expect(requests).toHaveLength(4);
      expect(storedSession(stored)).toEqual({ token: TOKEN, expiresAt: SESSION_EXPIRY, user: ALICE });
      expect(events).toEqual([
        { type: 'server-unavailable', user: ALICE },
        { type: 'token-refreshed', user: ALICE },
      ]);

      // Проверка закончена: новых запросов нет.
      await advance(SESSION_CHECK_RETRY_MS * 3);
      expect(requests).toHaveLength(4);
      expect(events).toHaveLength(2);
    });

    it('a server failure (5xx) is unavailability too; 401 after a repeat signs out once and stops', async () => {
      let answer = (): Response => json(502, { code: 'bad_gateway', message: 'Bad gateway' });
      const { service, requests, stored } = createStub({ [SESSION_URL]: () => answer() });
      stored.set(KEY, storeSession());
      const events: AuthEvent[] = [];
      service.onAuthStateChange((event) => {
        events.push(event);
      });
      await advance(0);
      await advance(SESSION_CHECK_RETRY_MS);

      // Два сбойных ответа — сессия на месте, событий нет.
      expect(requests).toHaveLength(2);
      expect(stored.get(KEY)).toBe(storeSession());
      expect(events).toEqual([{ type: 'server-unavailable', user: ALICE }]);

      // Сервер ответил 401: вход больше не действует.
      answer = refused;
      await advance(SESSION_CHECK_RETRY_MS);

      expect(requests).toHaveLength(3);
      expect(stored.has(KEY)).toBe(false);
      expect(await service.getSession()).toBeNull();
      expect(events).toEqual([
        { type: 'server-unavailable', user: ALICE },
        { type: 'signed-out', user: null, reason: 'rejected' },
      ]);

      // Сессии нет — повторять нечего.
      await advance(SESSION_CHECK_RETRY_MS * 2);
      expect(requests).toHaveLength(3);
      expect(events).toHaveLength(2);
    });

    it('the first check that succeeded sends no event and is not repeated', async () => {
      const { service, requests, stored } = createStub({});
      stored.set(KEY, storeSession());
      const events: AuthEvent[] = [];
      service.onAuthStateChange((event) => {
        events.push(event);
      });
      await advance(0);

      expect(requests).toHaveLength(1);
      expect(events).toEqual([]);

      await advance(SESSION_CHECK_RETRY_MS * 2);

      expect(requests).toHaveLength(1);
    });

    it('another refusal of the server (4xx) is not unavailability: no repeats, the session stays', async () => {
      const { service, requests, stored } = createStub({
        [SESSION_URL]: () => json(404, { code: 'not_found', message: 'Not found' }),
      });
      stored.set(KEY, storeSession());
      const events: AuthEvent[] = [];
      service.onAuthStateChange((event) => {
        events.push(event);
      });
      await advance(0);

      expect(requests).toHaveLength(1);
      expect(stored.get(KEY)).toBe(storeSession());
      expect(events).toEqual([]);

      await advance(SESSION_CHECK_RETRY_MS * 2);

      expect(requests).toHaveLength(1);
    });


    it('invalidate resets unavailable flag', async () => {
      const { service, stored } = createStub({ [SESSION_URL]: () => 'offline' });
      stored.set(KEY, storeSession());
      const events: AuthEvent[] = [];
      service.onAuthStateChange((event) => {
        events.push(event);
      });
      await advance(0);

      expect(events).toEqual([{ type: 'server-unavailable', user: ALICE }]);

      // invalidate сбрасывает unavailable.
      service.invalidate();
      expect(events).toEqual([
        { type: 'server-unavailable', user: ALICE },
        { type: 'signed-out', user: null, reason: 'rejected' },
      ]);
    });

    it('sign-out does not reset unavailable flag', async () => {
      let online = false;
      const { service, stored } = createStub({ [SESSION_URL]: () => (online ? sessionCheck() : 'offline') });
      stored.set(KEY, storeSession());
      const events: AuthEvent[] = [];
      service.onAuthStateChange((event) => {
        events.push(event);
      });
      await advance(0);

      // Первое падение — событие.
      expect(events).toEqual([{ type: 'server-unavailable', user: ALICE }]);

      // Сервер ответил — проверка успешна, но unavailable остаётся true до следующего провала.
      online = true;
      await advance(SESSION_CHECK_RETRY_MS);
      await vi.advanceTimersByTimeAsync(1);
      expect(events).toEqual([
        { type: 'server-unavailable', user: ALICE },
        { type: 'token-refreshed', user: ALICE },
      ]);

      // Выход — unavailable не сбрасывается, повтор отменяется.
      await service.signOut();
      expect(events).toEqual([
        { type: 'server-unavailable', user: ALICE },
        { type: 'token-refreshed', user: ALICE },
        { type: 'signed-out', user: null, reason: 'sign-out' },
      ]);
    });

    it('«Выйти» while the server is unavailable: the removed session is not checked again', async () => {
      const { service, requests, stored } = createStub({ [SESSION_URL]: () => 'offline', [LOGOUT_URL]: () => 'offline' });
      stored.set(KEY, storeSession());
      service.onAuthStateChange(() => undefined);
      await advance(0);
      const checks = (): number => requests.filter((request) => request.url === SESSION_URL).length;
      expect(checks()).toBe(1);

      await service.signOut();
      await advance(SESSION_CHECK_RETRY_MS * 2);

      expect(checks()).toBe(1);
    });

    it('a new sign-in cancels the pending repeat: the new session is not checked again', async () => {
      let online = false;
      const { service, requests, stored } = createStub({
        [SESSION_URL]: () => (online ? sessionCheck() : 'offline'),
        [LOGIN_URL]: () => (online ? json(200, sessionBody('token-new')) : 'offline'),
      });
      stored.set(KEY, storeSession());
      service.onAuthStateChange(() => undefined);
      await advance(0);

      online = true;
      expect(await service.signIn('alice@example.test', 'secret-1')).toEqual({ ok: true });
      await advance(SESSION_CHECK_RETRY_MS * 2);

      expect(storedSession(stored)).toEqual(sessionBody('token-new'));
      expect(requests.filter((request) => request.url === SESSION_URL)).toHaveLength(1);
    });

    it('a late 401 for the former token does not remove the session signed in meanwhile', async () => {
      const answer = deferred<Response>();
      const { service, stored } = createStub({
        [SESSION_URL]: () => answer.promise,
        [LOGIN_URL]: () => json(200, sessionBody('token-new')),
      });
      stored.set(KEY, storeSession());
      const events: AuthEvent[] = [];
      service.onAuthStateChange((event) => {
        events.push(event);
      });
      await advance(0);

      // Проверка прежнего токена ждёт ответа — а пользователь тем временем вошёл заново.
      await service.signIn('alice@example.test', 'secret-1');
      answer.resolve(refused());
      await advance(0);

      expect(storedSession(stored)).toEqual(sessionBody('token-new'));
      expect(events).toEqual([{ type: 'signed-in', user: ALICE }]);
    });

    it('a late success for the former token does not restore the session after «Выйти»', async () => {
      const answer = deferred<Response>();
      const { service, requests, stored } = createStub({ [SESSION_URL]: () => answer.promise, [LOGOUT_URL]: noContent });
      stored.set(KEY, storeSession());
      const events: AuthEvent[] = [];
      service.onAuthStateChange((event) => {
        events.push(event);
      });
      await advance(0);

      await service.signOut();
      answer.resolve(sessionCheck());
      await advance(0);

      expect(stored.has(KEY)).toBe(false);
      expect(await service.getSession()).toBeNull();
      expect(events).toEqual([{ type: 'signed-out', user: null, reason: 'sign-out' }]);
      expect(requests.filter((request) => request.url === SESSION_URL)).toHaveLength(1);
    });

    it('session check returns 200 with a text body → server-unavailable event and retry', async () => {
      vi.useFakeTimers();
      const { service, requests, stored } = createStub({
        [SESSION_URL]: () => new Response('<html><body>Требуется подтверждение</body></html>', { status: 200 }),
      });
      stored.set(KEY, JSON.stringify({ token: TOKEN, expiresAt: SESSION_EXPIRY, user: ALICE }));
      const events: AuthEvent[] = [];
      service.onAuthStateChange((event) => {
        events.push(event);
      });
      await advance(0);

      // 200 с текстовым телом — не API-ответ: считается недоступностью.
      expect(events).toEqual([{ type: 'server-unavailable', user: ALICE }]);
      expect(storedSession(stored).expiresAt).toBe(SESSION_EXPIRY);

      // Повтор — ровно через 30 секунд.
      await advance(SESSION_CHECK_RETRY_MS - 1);
      await advance(1);
      expect(requests.filter((r: StubRequest) => r.url === SESSION_URL)).toHaveLength(2);

      vi.useRealTimers();
    });
  });

  it('onAuthStateChange(): without a stored session the background check makes no request', async () => {
    const { service, requests } = createStub({});

    service.onAuthStateChange(() => undefined);
    await settle();

    expect(requests).toHaveLength(0);
  });

  it('onAuthStateChange(): sign-in and sign-out arrive at every subscriber; unsubscribe stops them', async () => {
    const { service } = createStub({ [LOGIN_URL]: () => json(200, sessionBody()), [LOGOUT_URL]: noContent });
    const first: AuthEvent[] = [];
    const second: AuthEvent[] = [];
    const stopFirst = service.onAuthStateChange((event) => {
      first.push(event);
    });
    service.onAuthStateChange((event) => {
      second.push(event);
    });
    await settle();
    expect(first).toEqual([]);
    expect(second).toEqual([]);

    await service.signIn('alice@example.test', 'secret-1');
    await service.signOut();

    expect(first).toEqual([
      { type: 'signed-in', user: ALICE },
      { type: 'signed-out', user: null, reason: 'sign-out' },
    ]);
    expect(second).toEqual(first);

    stopFirst();
    await service.signIn('alice@example.test', 'secret-1');

    expect(first).toHaveLength(2);
    expect(second).toHaveLength(3);
  });

  it('recovery parameters from the address: the session is stored and the first subscriber gets password-recovery synchronously', async () => {
    const recovery = { token: 'token-recovery', userId: 'user-alice', email: 'alice@example.test' };
    const { service, requests, stored } = createStub({}, { recovery });

    // Сессия из ссылки доступна сразу — без сети и без запроса.
    expect(await service.getSession()).toEqual(ALICE);
    expect(service.token()).toBe('token-recovery');

    const first: AuthEvent[] = [];
    const second: AuthEvent[] = [];
    service.onAuthStateChange((event) => {
      first.push(event);
    });
    // Событие восстановления отдаётся первому подписанту синхронно — при подписке.
    expect(first).toEqual([{ type: 'password-recovery', user: ALICE }]);
    service.onAuthStateChange((event) => {
      second.push(event);
    });

    await settle();

    expect(second).toEqual([]);
    // Фоновая проверка уточнила срок сессии.
    expect(requests[0]?.url).toBe(SESSION_URL);
    expect(requests[0]?.authorization).toBe('Bearer token-recovery');
    expect(storedSession(stored)).toEqual({ token: 'token-recovery', expiresAt: SESSION_EXPIRY, user: ALICE });
  });

  it('a recovery session keeps working while the server is unreachable: its expiry is unknown until the server answers', async () => {
    // Фейковые часы: неудачная проверка планирует повтор, которому не место в реальном времени теста.
    vi.useFakeTimers();
    const recovery = { token: 'token-recovery', userId: 'user-alice', email: 'alice@example.test' };
    const { service, stored } = createStub({ [SESSION_URL]: () => 'offline' }, { recovery });
    service.onAuthStateChange(() => undefined);
    await advance(0);

    expect(await service.getSession()).toEqual(ALICE);
    expect(storedSession(stored)).toEqual({ token: 'token-recovery', expiresAt: null, user: ALICE });
  });

  it('invalidate(): removes the session and emits signed-out once; without a session it does nothing', async () => {
    const { service, stored } = createStub({ [LOGIN_URL]: () => json(200, sessionBody()) });
    const events: AuthEvent[] = [];
    service.onAuthStateChange((event) => {
      events.push(event);
    });
    await service.signIn('alice@example.test', 'secret-1');

    service.invalidate();
    service.invalidate();

    expect(await service.getSession()).toBeNull();
    expect(stored.has(KEY)).toBe(false);
    await settle();
    expect(events).toEqual([
      { type: 'signed-in', user: ALICE },
      { type: 'signed-out', user: null, reason: 'rejected' },
    ]);
  });
});
