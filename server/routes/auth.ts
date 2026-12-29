/**
 * Маршруты /api/auth/*: регистрация, вход, выход, сессия, восстановление пароля.
 *
 * Сессия — случайный токен (заголовок Authorization: Bearer), в базе его sha256-хэш;
 * срок 30 суток, продлевается при обращении, когда осталось меньше 29 дней. Восстановление
 * пароля — одноразовый токен сроком 1 час: ссылка с ним пишется в outbox (mailbox.ts),
 * её открытие создаёт полноценную сессию и возвращает в приложение с токеном в якоре адреса.
 */
import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { Request, RequestHandler } from 'express';
import type { Database, UserRecord } from '../db.ts';
import {
  ApiError,
  isValidEmail,
  normalizeEmail,
  parseRedirectTarget,
  readBearerToken,
  readObject,
  readRequestHost,
  readRequestOrigin,
  readString,
} from '../http.ts';
import type { Mailbox } from '../mailbox.ts';
import { MIN_PASSWORD_LENGTH, hashPassword, verifyPassword } from '../passwords.ts';
import type { RateLimiter } from '../rateLimit.ts';
import { newToken, tokenHash } from '../tokens.ts';

const DAY_MS = 86_400_000;

export interface AuthRouteDependencies {
  readonly db: Database;
  readonly mailbox: Mailbox;
  readonly limiter: RateLimiter;
  /** Часы сервера. */
  readonly now: () => Date;
  readonly sessionTtlMs: number;
  readonly recoveryTtlMs: number;
}

/** Сессия запроса: подтверждённый токен и его владелец. */
export interface SessionAuth {
  readonly tokenHash: string;
  readonly userId: string;
  readonly expiresAt: string;
}

/** Открытая сессия в теле ответа. */
interface SessionResponse {
  readonly token: string;
  readonly expiresAt: string;
  readonly user: { readonly id: string; readonly email: string };
}

/** Параметры маршрута ссылки восстановления. */
interface RecoveryParams {
  readonly token: string;
}

/** Страница просроченной или уже использованной ссылки — как письмо, которое больше не действует. */
const RECOVERY_EXPIRED_PAGE = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>Ссылка недействительна</title>
</head>
<body>
<p>Ссылка недействительна или устарела. Запросите новую ссылку в приложении: «Войти» → «Забыли пароль?».</p>
</body>
</html>
`;

/** Адрес клиента — для ключа ограничения попыток; IPv4-адрес без приставки IPv6. */
function requestIp(req: Request): string {
  const address = req.socket.remoteAddress ?? 'unknown';
  return address.startsWith('::ffff:') ? address.slice('::ffff:'.length) : address;
}

/** Считает обращение по адресу и email; лимит исчерпан — 429 с Retry-After. */
function limitAttempts(deps: AuthRouteDependencies, req: Request, email: string): void {
  const key = `${requestIp(req)}|${email}`;
  if (deps.limiter.allow(key)) {
    return;
  }
  throw new ApiError('over_request_rate_limit', Math.ceil(deps.limiter.retryAfterMs(key) / 1000));
}

/** Читает пароль из тела; не строка нужной длины — 422 weak_password. */
function readPassword(body: Readonly<Record<string, unknown>>): string {
  const password = readString(body['password']);
  if (password === null || password.length < MIN_PASSWORD_LENGTH) {
    throw new ApiError('weak_password');
  }
  return password;
}

/** Создаёт сессию пользователя на sessionTtlMs вперёд. */
function openSession(deps: AuthRouteDependencies, userId: string): { token: string; expiresAt: string } {
  const token = newToken();
  const now = deps.now();
  const expiresAt = new Date(now.getTime() + deps.sessionTtlMs).toISOString();
  deps.db.insertSession(tokenHash(token), userId, now.toISOString(), expiresAt);
  return { token, expiresAt };
}

function toUser(user: UserRecord): { id: string; email: string } {
  return { id: user.id, email: user.email };
}

/** Проверяет токен запроса: сессия есть и не истекла; иначе 401 invalid_token. */
export function authenticate(db: Database, req: Pick<Request, 'headers'>, now: string): SessionAuth {
  const token = readBearerToken(req);  const record = token === null ? null : db.findSession(tokenHash(token));
  if (token === null || record === null || record.expiresAt <= now) {
    throw new ApiError('invalid_token');
  }
  return { tokenHash: record.tokenHash, userId: record.userId, expiresAt: record.expiresAt };
}

/** Создаёт маршруты авторизации. */
export function createAuthRouter(deps: AuthRouteDependencies): Router {
  const { db } = deps;
  const router = Router();

  /** Email из тела: сначала лимит попыток (по адресу и email), затем проверка вида адреса. */
  function readEmail(req: Request): string {
    const body = readObject(req.body);
    const email = normalizeEmail(readString(body['email']) ?? '');
    limitAttempts(deps, req, email);
    if (!isValidEmail(email)) {
      throw new ApiError('email_address_invalid');
    }
    return email;
  }

  const signUp: RequestHandler = async (req, res) => {
    const email = readEmail(req);
    const password = readPassword(readObject(req.body));
    // Проверка до хэша экономит работу, проверка после — закрывает окно между ними:
    // пока считался scrypt, тот же email мог успеть зарегистрировать другой запрос.
    if (db.findUserByEmail(email) !== null) {
      throw new ApiError('user_already_exists');
    }
    const passwordHash = await hashPassword(password);
    if (db.findUserByEmail(email) !== null) {
      throw new ApiError('user_already_exists');
    }
    const now = deps.now();
    const createdAt = now.toISOString();
    const user: UserRecord = { id: randomUUID(), email, passwordHash, createdAt, updatedAt: createdAt };
    db.insertUser(user);
    const session = openSession(deps, user.id);
    const response: SessionResponse = { token: session.token, expiresAt: session.expiresAt, user: toUser(user) };
    res.status(201).json(response);
  };

  const login: RequestHandler = async (req, res) => {
    const email = readEmail(req);
    const password = readString(readObject(req.body)['password']) ?? '';
    // Неверный пароль и неизвестный адрес отвечают одинаково: существование аккаунта не раскрывается.
    const user = db.findUserByEmail(email);
    const valid = user !== null && (await verifyPassword(password, user.passwordHash));
    if (user === null || !valid) {
      throw new ApiError('invalid_credentials');
    }
    const session = openSession(deps, user.id);
    const response: SessionResponse = { token: session.token, expiresAt: session.expiresAt, user: toUser(user) };
    res.status(200).json(response);
  };

  const logout: RequestHandler = (req, res) => {
    const auth = authenticate(db, req, deps.now().toISOString());
    db.deleteSession(auth.tokenHash);
    res.status(204).end();
  };

  const session: RequestHandler = (req, res) => {
    const auth = authenticate(db, req, deps.now().toISOString());
    const now = deps.now();
    let expiresAt = auth.expiresAt;
    // Продление — пока до истечения меньше срока минус сутки: после него срок снова полный,
    // поэтому запись в базу случается не чаще раза в сутки.
    const remainingMs = Date.parse(auth.expiresAt) - now.getTime();
    if (remainingMs < deps.sessionTtlMs - DAY_MS) {
      expiresAt = new Date(now.getTime() + deps.sessionTtlMs).toISOString();
      db.updateSessionExpiry(auth.tokenHash, expiresAt);
    }
    const user = db.findUserById(auth.userId);
    if (user === null) {
      throw new ApiError('invalid_token');
    }
    res.status(200).json({ expiresAt, user: toUser(user) });
  };

  const recover: RequestHandler = (req, res) => {
    const email = readEmail(req);
    const target = parseRedirectTarget(readObject(req.body)['redirectTo'], readRequestHost(req));
    if (target === null) {
      throw new ApiError('invalid_redirect_to');
    }
    const user = db.findUserByEmail(email);
    if (user !== null) {
      // Действительна одна ссылка: новая отменяет прежние.
      db.deleteRecoveryTokens(user.id);
      const token = newToken();
      const now = deps.now();
      db.insertRecoveryToken(tokenHash(token), user.id, new Date(now.getTime() + deps.recoveryTtlMs).toISOString());
      // Ссылка ведёт на сервер, каким его увидел клиент (напрямую, из сети, через туннель),
      // а возвращает в приложение по адресу страницы — в том числе на GitHub Pages.
      const origin = readRequestOrigin(req);
      if (origin === null) {
        throw new ApiError('invalid_redirect_to');
      }
      const link = `${origin}/api/auth/recovery/${token}?redirect_to=${encodeURIComponent(target.href)}`;
      deps.mailbox.deliverRecovery({ email, link, createdAt: now.toISOString() });
    }
    // Ответ один и тот же для любого адреса: существует ли аккаунт, не раскрывается.
    res.status(200).json({});
  };

  const openRecovery: RequestHandler<RecoveryParams> = (req, res) => {
    const now = deps.now();
    const record = db.findRecoveryToken(tokenHash(req.params.token));
    if (record === null || record.expiresAt <= now.toISOString()) {
      res.status(410).type('html').send(RECOVERY_EXPIRED_PAGE);
      return;
    }
    const user = db.findUserById(record.userId);
    if (user === null) {
      res.status(410).type('html').send(RECOVERY_EXPIRED_PAGE);
      return;
    }
    // Ссылка одноразовая: открывается, токен удаляется.
    db.deleteRecoveryToken(tokenHash(req.params.token));
    const session = openSession(deps, user.id);
    // Адрес возврата — тот же host, что у запроса, или доверенный хост из списка; иначе — корень приложения.
    const target = parseRedirectTarget(req.query['redirect_to'], readRequestHost(req));
    const base = target === null ? '/' : target.href;
    const fragment = `recovery=${encodeURIComponent(session.token)}&uid=${encodeURIComponent(user.id)}&email=${encodeURIComponent(user.email)}`;
    res.redirect(302, `${base}#${fragment}`);
  };

  const changePassword: RequestHandler = async (req, res) => {
    const auth = authenticate(db, req, deps.now().toISOString());
    const password = readPassword(readObject(req.body));
    const passwordHash = await hashPassword(password);
    db.updatePassword(auth.userId, passwordHash, deps.now().toISOString());
    // Остальные сессии и ссылки восстановления отозваны: вход остаётся только у этого браузера.
    db.deleteOtherSessions(auth.userId, auth.tokenHash);
    db.deleteRecoveryTokens(auth.userId);
    res.status(204).end();
  };

  router.post('/signup', signUp);
  router.post('/login', login);
  router.post('/logout', logout);
  router.get('/session', session);
  router.post('/recover', recover);
  router.get('/recovery/:token', openRecovery);
  router.put('/password', changePassword);
  return router;
}
