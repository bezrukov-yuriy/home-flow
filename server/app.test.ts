// @vitest-environment node
// Приложение проверяется через настоящий HTTP: сервер слушает свободный порт на 127.0.0.1,
// запросы идут встроенным fetch (и node:http — для «сырых» путей и заголовков),
// база — во временном каталоге, часы сервера двигает тест.
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app.ts';
import type { AppDependencies } from './app.ts';
import { openDatabase } from './db.ts';
import type { Database } from './db.ts';

const START = Date.parse('2026-12-25T12:00:00.000Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const SESSION_TTL_MS = 30 * DAY;
const RECOVERY_TTL_MS = HOUR;
const RATE_LIMIT = { max: 10, windowMs: MINUTE };
const ALICE = { email: 'alice@example.test', password: 'secret-1' };

/** Момент через offsetMs после старта часов сервера — строкой ISO. */
const iso = (offsetMs: number): string => new Date(START + offsetMs).toISOString();

interface Reply {
  readonly status: number;
  readonly headers: Headers;
  readonly text: string;
  /** Разобранный JSON ответа или null. */
  readonly body: unknown;
}

interface SessionBody {
  readonly token: string;
  readonly expiresAt: string;
  readonly user: { readonly id: string; readonly email: string };
}

interface Letter {
  readonly email: string;
  readonly link: string;
  readonly createdAt: string;
}

interface TestServer {
  readonly origin: string;
  readonly dir: string;
  readonly outboxDir: string;
  readonly distDir: string;
  readonly db: Database;
  readonly log: ReturnType<typeof vi.fn<(message: string) => void>>;
  readonly logError: ReturnType<typeof vi.fn<(error: unknown) => void>>;
  /** Сдвигает часы сервера на ms вперёд. */
  advance(ms: number): void;
  close(): Promise<void>;
}

interface StartOptions {
  /** Создать dist/ с файлами; false — сборки нет. */
  readonly dist?: boolean;
  /** Уже открытая база вместо новой во временном каталоге. */
  readonly db?: Database;
}

const servers: TestServer[] = [];

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function toReply(status: number, headers: Headers, text: string): Reply {
  return { status, headers, text, body: parseJson(text) };
}

/** Поле объекта ответа; undefined — нет объекта или нет поля. */
function field(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  return (value as Record<string, unknown>)[key];
}

function text(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error(`ожидалась строка, получено ${typeof value}`);
  }
  return value;
}

function sessionOf(reply: Reply): SessionBody {
  const user = field(reply.body, 'user');
  return {
    token: text(field(reply.body, 'token')),
    expiresAt: text(field(reply.body, 'expiresAt')),
    user: { id: text(field(user, 'id')), email: text(field(user, 'email')) },
  };
}

async function startServer(options: StartOptions = {}): Promise<TestServer> {
  const dir = mkdtempSync(join(tmpdir(), 'home-flow-server-'));
  const db = options.db ?? openDatabase(join(dir, 'test.db'));
  let time = START;
  const log = vi.fn<(message: string) => void>();
  const logError = vi.fn<(error: unknown) => void>();
  const distDir = join(dir, 'dist');
  if (options.dist !== false) {
    mkdirSync(join(distDir, 'icons'), { recursive: true });
    mkdirSync(join(distDir, 'assets'), { recursive: true });
    writeFileSync(join(distDir, 'index.html'), '<!doctype html><title>Home Flow</title><p>приложение</p>');
    writeFileSync(join(distDir, 'plan.html'), '<!doctype html><title>План</title>');
    writeFileSync(join(distDir, 'icons', 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    writeFileSync(join(distDir, 'assets', 'app.css'), 'body { color: black; }');
  }
  const deps: AppDependencies = {
    db,
    distDir,
    outboxDir: join(dir, 'outbox'),
    sessionTtlMs: SESSION_TTL_MS,
    recoveryTtlMs: RECOVERY_TTL_MS,
    rateLimit: RATE_LIMIT,
    now: () => new Date(time),
    log,
    logError,
  };
  const server = createApp(deps).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('сервер не сообщил порт');
  }
  const started: TestServer = {
    origin: `http://127.0.0.1:${address.port}`,
    dir,
    outboxDir: deps.outboxDir,
    distDir,
    db,
    log,
    logError,
    advance: (ms) => {
      time += ms;
    },
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
  servers.push(started);
  return started;
}

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.close();
    server.db.close();
    rmSync(server.dir, { recursive: true, force: true });
  }
});

interface CallOptions {
  readonly token?: string | null;
  /** Объект уходит JSON-ом; строка — как есть. */
  readonly body?: unknown;
  readonly contentType?: string;
  readonly headers?: Readonly<Record<string, string>>;
}

async function call(server: TestServer, method: string, path: string, options: CallOptions = {}): Promise<Reply> {
  const headers = new Headers(options.headers);
  if (options.token) {
    headers.set('Authorization', `Bearer ${options.token}`);
  }
  const payload =
    options.body === undefined ? undefined : typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
  if (payload !== undefined) {
    headers.set('Content-Type', options.contentType ?? 'application/json');
  }
  const response = await fetch(server.origin + path, { method, headers, body: payload, redirect: 'manual' });
  return toReply(response.status, response.headers, await response.text());
}

/** Запрос node:http: путь уходит как записан (с «..»), заголовок Host задаётся тестом. */
function rawCall(
  server: TestServer,
  method: string,
  path: string,
  headers: Readonly<Record<string, string>> = {},
  body?: string,
): Promise<Reply> {
  const { hostname, port } = new URL(server.origin);
  return new Promise((resolve, reject) => {
    const request = httpRequest({ hostname, port: Number(port), method, path, headers }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
      });
      response.on('end', () => {
        const responseHeaders = new Headers();
        for (const [name, value] of Object.entries(response.headers)) {
          if (typeof value === 'string') {
            responseHeaders.set(name, value);
          }
        }
        resolve(toReply(response.statusCode ?? 0, responseHeaders, Buffer.concat(chunks).toString('utf8')));
      });
    });
    request.on('error', reject);
    request.end(body);
  });
}

/** Регистрирует пользователя и возвращает его сессию. */
async function signUp(server: TestServer, email = ALICE.email, password = ALICE.password): Promise<SessionBody> {
  const reply = await call(server, 'POST', '/api/auth/signup', { body: { email, password } });
  if (reply.status !== 201) {
    throw new Error(`регистрация не удалась: ${reply.status} ${reply.text}`);
  }
  return sessionOf(reply);
}

/** Запрашивает восстановление пароля; возвращает единственное письмо в каталоге outbox. */
async function recover(server: TestServer, email = ALICE.email): Promise<Letter> {
  const reply = await call(server, 'POST', '/api/auth/recover', { body: { email, redirectTo: `${server.origin}/` } });
  if (reply.status !== 200) {
    throw new Error(`восстановление не удалось: ${reply.status} ${reply.text}`);
  }
  return letters(server).at(-1) as Letter;
}

function letters(server: TestServer): Letter[] {
  if (!existsSync(server.outboxDir)) {
    return [];
  }
  return readdirSync(server.outboxDir)
    .sort()
    .map((name) => JSON.parse(readFileSync(join(server.outboxDir, name), 'utf8')) as Letter);
}

/** Путь ссылки с параметрами — относительно origin запроса. */
function pathOf(link: string): string {
  const url = new URL(link);
  return url.pathname + url.search;
}

/** Якорь адреса возврата из заголовка Location: recovery, uid, email. */
function fragmentOf(location: string): URLSearchParams {
  return new URLSearchParams(new URL(location, 'http://fragment.invalid').hash.slice(1));
}

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

describe('регистрация, вход и выход', () => {
  it('signup creates the account and signs in at once', async () => {
    const server = await startServer();

    const reply = await call(server, 'POST', '/api/auth/signup', {
      body: { email: '  Alice@Example.Test ', password: 'secret-1' },
    });

    expect(reply.status).toBe(201);
    expect(reply.headers.get('Content-Type')).toContain('application/json');
    const session = sessionOf(reply);
    expect(session.expiresAt).toBe(iso(SESSION_TTL_MS));
    expect(session.user.email).toBe('alice@example.test');
    expect(session.user.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(session.token.length).toBeGreaterThanOrEqual(40);

    // В базе — нормализованный адрес и хэш пароля; токен сессии хранится только хэшем.
    const user = server.db.findUserByEmail('alice@example.test');
    expect(user).toMatchObject({ id: session.user.id, createdAt: iso(0), updatedAt: iso(0) });
    expect(user?.passwordHash).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(user?.passwordHash).not.toContain('secret-1');
    expect(server.db.findSession(sha256(session.token))).toMatchObject({ userId: session.user.id, expiresAt: iso(SESSION_TTL_MS) });
    expect(server.db.findSession(session.token)).toBeNull();
  });

  it('login → session → logout; after the logout the token is rejected', async () => {
    const server = await startServer();
    const signedUp = await signUp(server);

    const login = await call(server, 'POST', '/api/auth/login', { body: ALICE });

    expect(login.status).toBe(200);
    const session = sessionOf(login);
    expect(session.user).toEqual(signedUp.user);
    expect(session.token).not.toBe(signedUp.token);

    const read = await call(server, 'GET', '/api/auth/session', { token: session.token });
    expect(read.status).toBe(200);
    expect(read.body).toEqual({ expiresAt: iso(SESSION_TTL_MS), user: signedUp.user });

    const logout = await call(server, 'POST', '/api/auth/logout', { token: session.token });
    expect(logout.status).toBe(204);
    expect(logout.text).toBe('');

    const after = await call(server, 'GET', '/api/auth/session', { token: session.token });
    expect(after.status).toBe(401);
    expect(after.body).toEqual({ code: 'invalid_token', message: expect.any(String) });
    expect((await call(server, 'POST', '/api/auth/logout', { token: session.token })).status).toBe(401);
  });

  it('a wrong password and an unknown email → 400 invalid_credentials', async () => {
    const server = await startServer();
    await signUp(server);

    for (const credentials of [{ email: ALICE.email, password: 'wrong-1' }, { email: 'bob@example.test', password: 'secret-1' }]) {
      const reply = await call(server, 'POST', '/api/auth/login', { body: credentials });
      expect(reply.status).toBe(400);
      expect(reply.body).toEqual({ code: 'invalid_credentials', message: expect.any(String) });
    }
  });

  it('a second signup with the same email → 409 user_already_exists', async () => {
    const server = await startServer();
    await signUp(server, 'alice@example.test');

    const reply = await call(server, 'POST', '/api/auth/signup', { body: { email: 'ALICE@example.test', password: 'other-1' } });

    expect(reply.status).toBe(409);
    expect(reply.body).toEqual({ code: 'user_already_exists', message: expect.any(String) });
    // Сессия не выдаётся, второй пользователь не появился.
    expect(server.db.findUserByEmail('alice@example.test')?.email).toBe('alice@example.test');
    expect(field(reply.body, 'token')).toBeUndefined();
  });

  it('a short password → 422 weak_password; an invalid or missing email → 400 email_address_invalid', async () => {
    const server = await startServer();

    const short = await call(server, 'POST', '/api/auth/signup', { body: { email: ALICE.email, password: '123' } });
    expect(short.status).toBe(422);
    expect(short.body).toEqual({ code: 'weak_password', message: expect.any(String) });

    for (const body of [{ email: 'not-an-email', password: 'secret-1' }, { password: 'secret-1' }, {}, { email: 42, password: 'secret-1' }]) {
      const reply = await call(server, 'POST', '/api/auth/signup', { body });
      expect(reply.status).toBe(400);
      expect(reply.body).toEqual({ code: 'email_address_invalid', message: expect.any(String) });
    }

    const login = await call(server, 'POST', '/api/auth/login', { body: { email: 'not-an-email', password: 'secret-1' } });
    expect(login.status).toBe(400);
    expect(field(login.body, 'code')).toBe('email_address_invalid');
    // Пароль не строка или пуст — учётные данные не подходят.
    const noPassword = await call(server, 'POST', '/api/auth/login', { body: { email: ALICE.email } });
    expect(noPassword.status).toBe(400);
    expect(field(noPassword.body, 'code')).toBe('invalid_credentials');
  });

  it('without a token, with another scheme or with an unknown token → 401 invalid_token', async () => {
    const server = await startServer();
    await signUp(server);

    for (const token of [null, 'unknown-token']) {
      const reply = await call(server, 'GET', '/api/auth/session', { token });
      expect(reply.status).toBe(401);
      expect(reply.body).toEqual({ code: 'invalid_token', message: expect.any(String) });
    }
    const basic = await call(server, 'GET', '/api/auth/session', { headers: { Authorization: 'Basic abc' } });
    expect(basic.status).toBe(401);
  });
});

describe('сессия', () => {
  it('stops working 30 days after the login, if it is not used meanwhile', async () => {
    const server = await startServer();
    const { token } = await signUp(server);

    server.advance(SESSION_TTL_MS);

    expect((await call(server, 'GET', '/api/auth/session', { token })).status).toBe(401);
  });

  it('is renewed when less than 29 days remain — not more than once a day', async () => {
    const server = await startServer();
    const { token } = await signUp(server);

    // Прошли сутки: осталось 29 дней — до порога продления срок не меняется.
    server.advance(DAY);
    const untouched = await call(server, 'GET', '/api/auth/session', { token });
    expect(field(untouched.body, 'expiresAt')).toBe(iso(SESSION_TTL_MS));
    expect(server.db.findSession(sha256(token))?.expiresAt).toBe(iso(SESSION_TTL_MS));

    // Прошло 2 дня: осталось 28 дней — сессия продлевается ещё на 30 от текущего момента.
    server.advance(DAY);
    const renewed = await call(server, 'GET', '/api/auth/session', { token });
    expect(field(renewed.body, 'expiresAt')).toBe(iso(2 * DAY + SESSION_TTL_MS));
    expect(server.db.findSession(sha256(token))?.expiresAt).toBe(iso(2 * DAY + SESSION_TTL_MS));

    // Прошёл ещё час: осталось почти 30 дней — новой записи в базу нет, срок тот же.
    server.advance(HOUR);
    const same = await call(server, 'GET', '/api/auth/session', { token });
    expect(field(same.body, 'expiresAt')).toBe(iso(2 * DAY + SESSION_TTL_MS));
    expect(server.db.findSession(sha256(token))?.expiresAt).toBe(iso(2 * DAY + SESSION_TTL_MS));
  });

  it('survives reopening the database file', async () => {
    const server = await startServer();
    const { token, user } = await signUp(server);
    const path = join(server.dir, 'test.db');
    await server.close();
    server.db.close();

    const reopened = openDatabase(path);
    const second = await startServer({ db: reopened });

    const reply = await call(second, 'GET', '/api/auth/session', { token });

    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ expiresAt: iso(SESSION_TTL_MS), user });
  });
});

describe('конфигурация пользователя', () => {
  it('nothing yet → save → read', async () => {
    const server = await startServer();
    const { token, user } = await signUp(server);
    const path = `/api/users/${user.id}/config`;
    const config = { app: 'home-flow', version: 1, values: { 'day-schedule': '[]', 'todo-list': '[{"title":"Первая"}]' } };

    const empty = await call(server, 'GET', path, { token });
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({ config: null, updatedAt: null });

    const saved = await call(server, 'PUT', path, { token, body: { config } });
    expect(saved.status).toBe(200);
    expect(field(saved.body, 'updatedAt')).toBe(iso(0));

    const read = await call(server, 'GET', path, { token });
    expect(read.body).toEqual({ config, updatedAt: iso(0) });

    server.advance(HOUR);
    const replaced = await call(server, 'PUT', path, { token, body: { config: { app: 'home-flow' } } });
    expect(field(replaced.body, 'updatedAt')).toBe(iso(HOUR));
    expect(field((await call(server, 'GET', path, { token })).body, 'config')).toEqual({ app: 'home-flow' });
  });

  it("another user's id → 403 forbidden", async () => {
    const server = await startServer();
    const alice = await signUp(server);
    const bob = await signUp(server, 'bob@example.test');
    const foreign = `/api/users/${bob.user.id}/config`;

    for (const reply of [
      await call(server, 'GET', foreign, { token: alice.token }),
      await call(server, 'PUT', foreign, { token: alice.token, body: { config: {} } }),
      await call(server, 'GET', '/api/users/user-nobody/config', { token: alice.token }),
    ]) {
      expect(reply.status).toBe(403);
      expect(reply.body).toEqual({ code: 'forbidden', message: expect.any(String) });
    }
    expect(server.db.findConfig(bob.user.id)).toBeNull();
  });

  it('without a session → 401', async () => {
    const server = await startServer();
    const { user } = await signUp(server);

    expect((await call(server, 'GET', `/api/users/${user.id}/config`)).status).toBe(401);
    expect((await call(server, 'PUT', `/api/users/${user.id}/config`, { body: { config: {} } })).status).toBe(401);
  });

  it('a body that is not JSON → 400 invalid_json; not an object → 400 invalid_body', async () => {
    const server = await startServer();
    const { token, user } = await signUp(server);
    const path = `/api/users/${user.id}/config`;

    const broken = await call(server, 'PUT', path, { token, body: '{"config": ' });
    expect(broken.status).toBe(400);
    expect(broken.body).toEqual({ code: 'invalid_json', message: expect.any(String) });

    const signUpBroken = await call(server, 'POST', '/api/auth/signup', { body: 'not json' });
    expect(field(signUpBroken.body, 'code')).toBe('invalid_json');

    // config отсутствует или не объект — в том числе когда само тело является JSON-массивом.
    for (const body of [{}, { config: null }, { config: 'text' }, { config: [1, 2] }, []]) {
      const reply = await call(server, 'PUT', path, { token, body });
      expect(reply.status).toBe(400);
      expect(reply.body).toEqual({ code: 'invalid_body', message: expect.any(String) });
    }
  });

  it('a body over 1 MB → 413 payload_too_large', async () => {
    const server = await startServer();
    const { token, user } = await signUp(server);

    const reply = await call(server, 'PUT', `/api/users/${user.id}/config`, {
      token,
      body: { config: { filler: 'x'.repeat(1024 * 1024 + 100) } },
    });

    expect(reply.status).toBe(413);
    expect(reply.body).toEqual({ code: 'payload_too_large', message: expect.any(String) });
  });

  it('an unknown /api path → 404 JSON not_found', async () => {
    const server = await startServer();

    for (const [method, path] of [['GET', '/api/x'], ['POST', '/api/auth/unknown'], ['GET', '/api'], ['GET', '/api/']] as const) {
      const reply = await call(server, method, path);
      expect(reply.status).toBe(404);
      expect(reply.headers.get('Content-Type')).toContain('application/json');
      expect(reply.body).toEqual({ code: 'not_found', message: expect.any(String) });
    }
  });

  it('an unexpected failure → 500 internal without the stack; the error goes to the log', async () => {
    const failure = new Error('база сломалась');
    const db = openDatabase(':memory:');
    const server = await startServer({
      db: {
        ...db,
        findConfig: () => {
          throw failure;
        },
      },
    });
    const alice = await signUp(server);

    const reply = await call(server, 'GET', `/api/users/${alice.user.id}/config`, { token: alice.token });

    expect(reply.status).toBe(500);
    expect(reply.body).toEqual({ code: 'internal', message: expect.any(String) });
    expect(reply.text).not.toContain('база сломалась');
    expect(server.logError).toHaveBeenCalledTimes(1);
    expect(server.logError).toHaveBeenCalledWith(failure);
  });
});

describe('восстановление пароля', () => {
  it('recover is always 200 and does not reveal the email; the link goes to the outbox and the log', async () => {
    const server = await startServer();
    await signUp(server);

    const unknown = await call(server, 'POST', '/api/auth/recover', { body: { email: 'bob@example.test', redirectTo: `${server.origin}/` } });
    expect(unknown.status).toBe(200);
    expect(unknown.body).toEqual({});
    expect(letters(server)).toEqual([]);

    const known = await recover(server, ' Alice@Example.Test ');
    expect(letters(server)).toEqual([{ email: 'alice@example.test', link: known.link, createdAt: iso(0) }]);
    expect(known.link.startsWith(`${server.origin}/api/auth/recovery/`)).toBe(true);
    expect(known.link.endsWith(`?redirect_to=${encodeURIComponent(`${server.origin}/`)}`)).toBe(true);
    expect(server.log).toHaveBeenCalledTimes(1);
    expect(String(server.log.mock.calls[0]?.[0])).toContain(known.link);
  });

  it('the link returns to the application with the session in the fragment — only once', async () => {
    const server = await startServer();
    const { user } = await signUp(server);
    const { link } = await recover(server);

    const reply = await call(server, 'GET', pathOf(link));

    expect(reply.status).toBe(302);
    const location = reply.headers.get('Location') ?? '';
    expect(location.startsWith(`${server.origin}/#recovery=`)).toBe(true);
    const fragment = fragmentOf(location);
    expect(fragment.get('uid')).toBe(user.id);
    expect(fragment.get('email')).toBe(user.email);
    const sessionToken = fragment.get('recovery') ?? '';
    expect(sessionToken.length).toBeGreaterThanOrEqual(40);

    // Токен в якоре — полноценная сессия.
    const session = await call(server, 'GET', '/api/auth/session', { token: sessionToken });
    expect(session.status).toBe(200);
    expect(session.body).toEqual({ expiresAt: iso(SESSION_TTL_MS), user });

    const again = await call(server, 'GET', pathOf(link));
    expect(again.status).toBe(410);
    expect(again.headers.get('Content-Type')).toContain('text/html');
    expect(again.text).toContain('недействительна');
  });

  it('the link stops working an hour after the request', async () => {
    const server = await startServer();
    await signUp(server);
    const { link } = await recover(server);

    server.advance(RECOVERY_TTL_MS);

    expect((await call(server, 'GET', pathOf(link))).status).toBe(410);
  });

  it('a new link invalidates the previous one', async () => {
    const server = await startServer();
    await signUp(server);
    const first = await recover(server);
    const second = await recover(server);

    expect(second.link).not.toBe(first.link);
    expect((await call(server, 'GET', pathOf(first.link))).status).toBe(410);
    expect((await call(server, 'GET', pathOf(second.link))).status).toBe(302);
  });

  it('a redirect to a foreign host: recover → 400; the link → still to the application root', async () => {
    const server = await startServer();
    await signUp(server);

    for (const redirectTo of ['https://evil.example/', 'http://127.0.0.1:1/', 'javascript:alert(1)', 'ftp://127.0.0.1/', '', 42]) {
      const reply = await call(server, 'POST', '/api/auth/recover', { body: { email: ALICE.email, redirectTo } });
      expect(reply.status).toBe(400);
      expect(reply.body).toEqual({ code: 'invalid_redirect_to', message: expect.any(String) });
    }
    expect((await call(server, 'POST', '/api/auth/recover', { body: { email: ALICE.email } })).status).toBe(400);
    expect(letters(server)).toEqual([]);

    const { link } = await recover(server);
    const forged = pathOf(link).replace(
      `redirect_to=${encodeURIComponent(`${server.origin}/`)}`,
      `redirect_to=${encodeURIComponent('https://evil.example/')}`,
    );

    const reply = await call(server, 'GET', forged);

    expect(reply.status).toBe(302);
    // Адрес возврата чужой — ссылка всё равно ведёт в приложение: корень того же origin.
    expect(reply.headers.get('Location')?.startsWith('/#recovery=')).toBe(true);
  });

  it('X-Forwarded-Host is honoured only when the server is reached through a local address', async () => {
    const server = await startServer();
    await signUp(server);
    const body = JSON.stringify({ email: ALICE.email, redirectTo: 'https://amber-0478.a.tuna.free/' });
    const json = 'application/json';

    // Туннель на этой машине: Host локальный, имя туннеля — в X-Forwarded-Host.
    const tunneled = await rawCall(server, 'POST', '/api/auth/recover', { 'Content-Type': json, 'X-Forwarded-Host': 'amber-0478.a.tuna.free' }, body);
    expect(tunneled.status).toBe(200);
    expect(letters(server).at(-1)?.link.startsWith('https://amber-0478.a.tuna.free/api/auth/recovery/')).toBe(true);

    // Напрямую: подделанный X-Forwarded-Host не проходит.
    const direct = await rawCall(server, 'POST', '/api/auth/recover', { Host: 'home.example', 'Content-Type': json, 'X-Forwarded-Host': 'evil.example' }, body);
    expect(direct.status).toBe(400);
    expect(field(direct.body, 'code')).toBe('invalid_redirect_to');
    // Напрямую с тем же host, что в redirectTo, — проходит.
    const own = await rawCall(server, 'POST', '/api/auth/recover', { Host: 'home.example', 'Content-Type': json }, JSON.stringify({ email: ALICE.email, redirectTo: 'http://home.example/' }));
    expect(own.status).toBe(200);
    expect(letters(server).at(-1)?.link.startsWith('http://home.example/api/auth/recovery/')).toBe(true);
  });

  it('the password change: the old password stops working, other sessions are revoked', async () => {
    const server = await startServer();
    const { token: older, user } = await signUp(server);
    const { link } = await recover(server);
    const location = (await call(server, 'GET', pathOf(link))).headers.get('Location') ?? '';
    const recovery = fragmentOf(location).get('recovery') ?? '';

    const changed = await call(server, 'PUT', '/api/auth/password', { token: recovery, body: { password: 'new-secret-1' } });

    expect(changed.status).toBe(204);
    expect(changed.text).toBe('');
    // Прежняя сессия того же пользователя отозвана, сессия смены продолжает работать.
    expect((await call(server, 'GET', '/api/auth/session', { token: older })).status).toBe(401);
    expect((await call(server, 'GET', '/api/auth/session', { token: recovery })).status).toBe(200);

    const oldPassword = await call(server, 'POST', '/api/auth/login', { body: ALICE });
    expect(oldPassword.status).toBe(400);
    expect(field(oldPassword.body, 'code')).toBe('invalid_credentials');

    const newPassword = await call(server, 'POST', '/api/auth/login', { body: { email: ALICE.email, password: 'new-secret-1' } });
    expect(newPassword.status).toBe(200);
    expect(sessionOf(newPassword).user).toEqual(user);
  });

  it('the password change without a session → 401; with a short password → 422 weak_password', async () => {
    const server = await startServer();
    const { token } = await signUp(server);

    expect((await call(server, 'PUT', '/api/auth/password', { body: { password: 'new-secret-1' } })).status).toBe(401);
    for (const password of ['123', undefined, 42]) {
      const reply = await call(server, 'PUT', '/api/auth/password', { token, body: { password } });
      expect(reply.status).toBe(422);
      expect(reply.body).toEqual({ code: 'weak_password', message: expect.any(String) });
    }
    // Пароль не изменился.
    expect((await call(server, 'POST', '/api/auth/login', { body: ALICE })).status).toBe(200);
  });
});

describe('ограничение попыток', () => {
  it('the 11th attempt within a minute → 429 over_request_rate_limit with Retry-After', async () => {
    const server = await startServer();
    // Регистрация — первое обращение по этому адресу и email: лимит общий для signup, login и recover.
    await signUp(server);

    for (let attempt = 1; attempt < RATE_LIMIT.max; attempt += 1) {
      const reply = await call(server, 'POST', '/api/auth/login', { body: { email: ALICE.email, password: 'wrong-1' } });
      expect(reply.status).toBe(400);
    }
    const limited = await call(server, 'POST', '/api/auth/login', { body: ALICE });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('Retry-After')).toBe(String(RATE_LIMIT.windowMs / SECOND));
    expect(limited.body).toEqual({ code: 'over_request_rate_limit', message: expect.any(String) });
    // Новая регистрация и восстановление под тем же адресом считаются в тот же лимит.
    expect(
      (await call(server, 'POST', '/api/auth/recover', { body: { email: ALICE.email, redirectTo: `${server.origin}/` } })).status,
    ).toBe(429);

    server.advance(RATE_LIMIT.windowMs);
    const afterWindow = await call(server, 'POST', '/api/auth/login', { body: ALICE });
    expect(afterWindow.status).toBe(200);
  });

  it('the limit is per email: another address is served', async () => {
    const server = await startServer();
    await signUp(server);
    await signUp(server, 'bob@example.test');

    for (let attempt = 1; attempt < RATE_LIMIT.max; attempt += 1) {
      await call(server, 'POST', '/api/auth/login', { body: { email: ALICE.email, password: 'wrong-1' } });
    }

    expect((await call(server, 'POST', '/api/auth/login', { body: { email: 'alice@example.test', password: 'secret-1' } })).status).toBe(429);
    expect((await call(server, 'POST', '/api/auth/login', { body: { email: 'bob@example.test', password: 'secret-1' } })).status).toBe(200);
  });
});

describe('страница «почтового ящика»', () => {
  it('GET /api/outbox from this computer: the letters as a page that is never cached', async () => {
    const server = await startServer();
    await signUp(server);
    const { link: first } = await recover(server);
    const { link: second } = await recover(server);

    const reply = await call(server, 'GET', '/api/outbox');

    expect(reply.status).toBe(200);
    expect(reply.headers.get('Content-Type')).toContain('text/html');
    expect(reply.headers.get('Cache-Control')).toBe('no-store');
    // Валидатора кэша нет: страница с токенами не проверяется условным запросом.
    expect(reply.headers.get('ETag')).toBeNull();
    expect(reply.headers.get('Content-Length')).toBe(String(Buffer.byteLength(reply.text)));
    expect(reply.headers.get('Content-Security-Policy')).toBe("default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
    expect(reply.headers.get('X-Content-Type-Options')).toBe('nosniff');
    // Письма — в странице текстом, свежие сверху; ссылки не кликабельны.
    expect(reply.text).toContain('alice@example.test');
    expect(reply.text.indexOf(second)).toBeGreaterThan(0);
    expect(reply.text.indexOf(second)).toBeLessThan(reply.text.indexOf(first));
    expect(reply.text).not.toContain('<a ');
    expect(reply.text).not.toContain('<script');
    expect(reply.text).toContain('Срок до');
  });

  it('before the first letter the page says there are none', async () => {
    const server = await startServer();

    const reply = await call(server, 'GET', '/api/outbox');

    expect(reply.status).toBe(200);
    expect(reply.text).toContain('Писем пока нет');
  });

  it('the email and the link are escaped in the page', async () => {
    const server = await startServer();
    await signUp(server, '<b>@example.test');
    await recover(server, '<b>@example.test');

    const reply = await call(server, 'GET', '/api/outbox');

    expect(reply.status).toBe(200);
    expect(reply.text).not.toContain('<b>@example.test');
    expect(reply.text).toContain('&lt;b&gt;@example.test');
  });

  it('the letter stops being current an hour later: the page says the term is over', async () => {
    const server = await startServer();
    await signUp(server);
    await recover(server);

    const fresh = await call(server, 'GET', '/api/outbox');
    server.advance(RECOVERY_TTL_MS);
    const later = await call(server, 'GET', '/api/outbox');

    expect(fresh.text).toContain('class="letter"');
    expect(later.text).toContain('class="letter expired"');
    expect(later.text).toContain('Срок вышел');
  });

  it('through a tunnel, with a foreign Host or from the network → 403 local_only, nothing about the letters', async () => {
    const server = await startServer();
    await signUp(server);
    const { link } = await recover(server);
    const port = new URL(server.origin).port;

    const denied = (reply: Reply): void => {
      expect(reply.status).toBe(403);
      expect(reply.headers.get('Content-Type')).toContain('application/json');
      expect(reply.body).toEqual({ code: 'local_only', message: expect.any(String) });
      expect(reply.text).not.toContain('alice@example.test');
      expect(reply.text).not.toContain(link);
    };

    // Туннель: соединение с loopback и локальный Host, но прокси оставил свой заголовок.
    for (const name of ['X-Forwarded-Host', 'X-Forwarded-For', 'Forwarded']) {
      denied(await rawCall(server, 'GET', '/api/outbox', { [name]: 'for=192.168.1.5;host=amber-0478.a.tuna.free' }));
    }
    // Чужое имя, указывающее на 127.0.0.1 (подмена DNS), и адрес в сети.
    for (const host of ['amber-0478.a.tuna.free', `192.168.1.5:${port}`, 'localhost.evil.example']) {
      denied(await rawCall(server, 'GET', '/api/outbox', { Host: host }));
    }

    // С этого компьютера открывается и по localhost, и по 127.0.0.1 (fetch выше ходит именно так).
    const byName = await rawCall(server, 'GET', '/api/outbox', { Host: `localhost:${port}` });
    expect(byName.status).toBe(200);
    expect(byName.text).toContain('alice@example.test');
  });

  it('the page does not exist outside /api and does not shadow the unknown-path answer', async () => {
    const server = await startServer();

    expect((await call(server, 'GET', '/outbox')).status).toBe(404);
    const reply = await call(server, 'GET', '/api/outbox/unknown');
    expect(reply.status).toBe(404);
    expect(reply.body).toEqual({ code: 'not_found', message: expect.any(String) });
  });
});

describe('статика', () => {
  it('files of dist/ are served with the right content type', async () => {
    const server = await startServer();

    const page = await call(server, 'GET', '/');
    expect(page.status).toBe(200);
    expect(page.headers.get('Content-Type')).toContain('text/html');
    expect(page.text).toContain('приложение');

    const svg = await call(server, 'GET', '/icons/icon.svg');
    expect(svg.status).toBe(200);
    expect(svg.headers.get('Content-Type')).toContain('image/svg+xml');

    const css = await call(server, 'GET', '/assets/app.css');
    expect(css.status).toBe(200);
    expect(css.headers.get('Content-Type')).toContain('text/css');

    expect((await call(server, 'GET', '/plan.html')).status).toBe(200);
    expect((await call(server, 'GET', '/index.html')).status).toBe(200);
    expect((await call(server, 'GET', '/?tab=todo')).text).toContain('приложение');
  });

  it('an unknown path → 404 as text', async () => {
    const server = await startServer();

    const reply = await call(server, 'GET', '/nowhere');

    expect(reply.status).toBe(404);
    expect(reply.headers.get('Content-Type')).toContain('text/plain');
    expect(reply.text).not.toContain('"code"');
  });

  it('a path outside dist/ does not leak files', async () => {
    const server = await startServer();

    // Путь как записан — «..» не нормализуется клиентом.
    const literal = await rawCall(server, 'GET', '/../package.json');
    expect(literal.status).not.toBe(200);
    expect(literal.text).not.toContain('"name": "home-flow"');

    const encoded = await call(server, 'GET', '/%2e%2e/package.json');
    expect(encoded.status).not.toBe(200);
    expect(encoded.text).not.toContain('"name": "home-flow"');

    const nested = await rawCall(server, 'GET', '/icons/../../package.json');
    expect(nested.status).not.toBe(200);
    expect(nested.text).not.toContain('home-flow');
  });

  it('without dist/ the root answers 503 with a hint; the API keeps working', async () => {
    const server = await startServer({ dist: false });

    const reply = await call(server, 'GET', '/');

    expect(reply.status).toBe(503);
    expect(reply.text).toContain('npm run build');
    expect((await call(server, 'GET', '/api/auth/session')).status).toBe(401);
    expect((await call(server, 'POST', '/api/auth/signup', { body: ALICE })).status).toBe(201);
  });
});
