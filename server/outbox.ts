/**
 * Страница «почтового ящика» сервера — GET /api/outbox: последние письма со ссылками
 * восстановления пароля. Почтового сервера нет, и mailbox.ts складывает письма файлами
 * в data/outbox/; ссылку, чтобы открыть её в другом браузере или на другом устройстве,
 * берут здесь и копируют вручную.
 *
 * Страница открывается только с самого компьютера сервера: соединение с loopback-адреса,
 * Host — локальное имя и ни одного заголовка прокси (X-Forwarded-*, Forwarded). Через
 * туннель или из локальной сети она отвечает 403 local_only — ссылка открывает вход
 * в любой аккаунт. Ссылки в странице не кликабельны: открытие расходует одноразовый токен,
 * поэтому клик выделяет ссылку целиком (user-select: all), а дальше её копируют. Скриптов
 * на странице нет (Content-Security-Policy: default-src 'none').
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Request, RequestHandler } from 'express';
import { ApiError, isJsonObject } from './http.ts';
import type { RecoveryLetter } from './mailbox.ts';

/** Сколько последних писем показывается на странице. */
export const OUTBOX_PAGE_LIMIT = 50;

const MINUTE_MS = 60_000;

/** Письмо из outbox и момент, после которого его ссылка не действует. */
export interface OutboxLetter extends RecoveryLetter {
  /** Имя файла письма — различает письма одной миллисекунды. */
  readonly name: string;
  /** Момент создания, в миллисекундах с эпохи. */
  readonly createdAtMs: number;
  /** Момент истечения ссылки — момент создания плюс срок ссылки, в миллисекундах с эпохи. */
  readonly expiresAtMs: number;
}

/** Откуда пришёл запрос: адрес соединения и заголовки — этого достаточно, чтобы узнать свой. */
export interface RequestSource {
  readonly remoteAddress: string | undefined;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
}

/** Часть запроса, по которой решается, с этого ли компьютера он пришёл. */
export function requestSource(req: Pick<Request, 'headers' | 'socket'>): RequestSource {
  return { remoteAddress: req.socket.remoteAddress, headers: req.headers };
}

/**
 * Loopback-адрес без приставки IPv6: вся 127.0.0.0/8 — в точечной записи (127.0.0.1)
 * и в шестнадцатеричной (7f00:1 — так та же запись ::ffff:127.0.0.1 выглядит без приставки),
 * — или ::1.
 */
const LOOPBACK_ADDRESS_PATTERN = /^(?:127(?:\.\d{1,3}){3}|\[?::1\]?|7f[0-9a-f]{2}:[0-9a-f]{1,4})$/i;

/** Loopback-адрес соединения; IPv4 с приставкой IPv6 (::ffff:127.0.0.1) — тоже loopback. */
function isLoopbackAddress(address: string): boolean {
  const bare = address.startsWith('::ffff:') ? address.slice('::ffff:'.length) : address;
  return LOOPBACK_ADDRESS_PATTERN.test(bare);
}

/** Локальное имя в заголовке Host: localhost, адрес из 127.0.0.0/8 или [::1] — с портом или без. */
const LOCAL_HOST_NAME_PATTERN = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::\d{1,5})?$/;

/** Имя в заголовке Host — локальное: его браузер подставляет, только когда страница открыта с этого компьютера. */
export function isLocalHostName(host: string): boolean {
  return LOCAL_HOST_NAME_PATTERN.test(host.trim().toLowerCase());
}

/** Заголовок, который между браузером и сервером ставит прокси или туннель. */
function isProxyHeader(name: string): boolean {
  const lower = name.toLowerCase();
  return lower === 'forwarded' || lower.startsWith('x-forwarded-');
}

/**
 * Запрос пришёл с этого компьютера: соединение с loopback-адреса, Host — локальное имя
 * (чужое имя, указывающее на 127.0.0.1, не проходит) и без заголовков прокси: за туннелем
 * соединение тоже loopback, но обращается к серверу не браузер этого компьютера.
 */
export function isLocalRequest(source: RequestSource): boolean {
  const address = source.remoteAddress;
  const host = source.headers.host;
  if (address === undefined || !isLoopbackAddress(address)) {
    return false;
  }
  if (typeof host !== 'string' || !isLocalHostName(host)) {
    return false;
  }
  return !Object.keys(source.headers).some(isProxyHeader);
}

/** Код ошибки Node (например, ENOENT), если он есть. */
function codeOf(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
}

/** Текст файла письма; не письмо — null. */
function parseLetter(name: string, text: string, recoveryTtlMs: number): OutboxLetter | null {
  const value: unknown = JSON.parse(text);
  if (!isJsonObject(value)) {
    return null;
  }
  const email = value['email'];
  const link = value['link'];
  const createdAt = value['createdAt'];
  if (typeof email !== 'string' || typeof link !== 'string' || typeof createdAt !== 'string') {
    return null;
  }
  const createdAtMs = Date.parse(createdAt);
  if (Number.isNaN(createdAtMs)) {
    return null;
  }
  return { name, email, link, createdAt, createdAtMs, expiresAtMs: createdAtMs + recoveryTtlMs };
}

/**
 * Читает из каталога outbox не больше limit писем — новые первыми. Каталога ещё нет —
 * писем не было; файл, который не читается или устроен не как письмо, пропускается.
 */
export async function readOutbox(
  outboxDir: string,
  recoveryTtlMs: number,
  limit: number = OUTBOX_PAGE_LIMIT,
): Promise<OutboxLetter[]> {
  let names: string[];
  try {
    names = await readdir(outboxDir);
  } catch (error) {
    if (codeOf(error) === 'ENOENT') {
      return [];
    }
    throw error;
  }
  const files = names.filter((name) => name.endsWith('.json')).sort();
  const letters = await Promise.all(
    files.map(async (name): Promise<OutboxLetter | null> => {
      try {
        return parseLetter(name, await readFile(join(outboxDir, name), 'utf8'), recoveryTtlMs);
      } catch {
        // Не читается (удалён, каталог) или не JSON — пропускается.
        return null;
      }
    }),
  );
  return letters
    .filter((letter): letter is OutboxLetter => letter !== null)
    .sort((a, b) => b.createdAtMs - a.createdAtMs || (a.name < b.name ? 1 : -1))
    .slice(0, limit);
}

/** Действует ли ссылка ещё: строго до момента истечения — в сам момент истечения она уже не действует (как в routes/auth.ts). */
function isLinkValid(letter: OutboxLetter, now: Date): boolean {
  return letter.expiresAtMs > now.getTime();
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** ЧЧ:ММ по местному времени компьютера сервера. */
function formatClock(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** ДД.ММ.ГГГГ, ЧЧ:ММ:СС по местному времени компьютера сервера. */
function formatMoment(date: Date): string {
  const day = `${pad2(date.getDate())}.${pad2(date.getMonth() + 1)}.${date.getFullYear()}`;
  return `${day}, ${formatClock(date)}:${pad2(date.getSeconds())}`;
}

/** Срок действия ссылки: пока она действует — до какого момента и сколько осталось, иначе — что срок вышел. */
export function expiryStatus(letter: OutboxLetter, now: Date): string {
  if (!isLinkValid(letter, now)) {
    return 'Срок вышел';
  }
  const minutes = Math.ceil((letter.expiresAtMs - now.getTime()) / MINUTE_MS);
  return `Срок до ${formatClock(new Date(letter.expiresAtMs))} (ещё ${minutes} мин)`;
}

/** Замены спецзнаков разметки. */
const HTML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Текст в разметку: спецзнаки заменяются сущностями — данные письма никогда не становятся HTML. */
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

/** Письмо в списке: email, срок ссылки, сама ссылка и момент создания. */
function renderLetter(letter: OutboxLetter, now: Date): string {
  const expired = isLinkValid(letter, now) ? '' : ' expired';
  return [
    `      <li class="letter${expired}">`,
    '        <div class="letter-head">',
    `          <span class="email">${escapeHtml(letter.email)}</span>`,
    `          <span class="status">${expiryStatus(letter, now)}</span>`,
    '        </div>',
    `        <code class="link">${escapeHtml(letter.link)}</code>`,
    `        <time datetime="${escapeHtml(letter.createdAt)}">${escapeHtml(formatMoment(new Date(letter.createdAtMs)))}</time>`,
    '      </li>',
  ].join('\n');
}

const PAGE_STYLE = `
body { margin: 0; padding: 24px; background: #161411; color: #ede8e0; font: 16px/1.45 system-ui, sans-serif; }
main { max-width: 72rem; margin: 0 auto; }
h1 { margin: 0 0 8px; font-size: 1.5rem; }
p { margin: 0 0 12px; max-width: 72ch; }
.letters { display: grid; gap: 12px; margin: 16px 0 0; padding: 0; list-style: none; }
.letter { padding: 12px 16px; border: 1px solid #3b362f; border-radius: 14px; background: #1f1c18; }
.letter.expired { opacity: 0.65; }
.letter-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 16px; }
.email { font-weight: 600; overflow-wrap: anywhere; }
.status { color: #7ddb90; white-space: nowrap; }
.expired .status { color: #ffb3b3; }
.link { display: block; margin: 8px 0 6px; padding: 8px 10px; border-radius: 6px; background: #2a2622; color: #bfe9f8;
  font: 14px/1.45 ui-monospace, Consolas, monospace; overflow-wrap: anywhere; user-select: all; cursor: text; }
time { font-size: 13px; color: #a89f93; }
`;

const EMPTY_STATE =
  '      <p class="empty">Писем пока нет. Запросите ссылку восстановления в приложении — «Войти» → «Забыли пароль?» — и она появится здесь.</p>';

/** Страница «почтового ящика»: заголовок, подсказка и список писем (или сообщение, что их нет). */
export function renderOutboxPage(letters: readonly OutboxLetter[], now: Date): string {
  const list = letters.length === 0 ? EMPTY_STATE : `      <ul class="letters">\n${letters.map((letter) => renderLetter(letter, now)).join('\n')}\n      </ul>`;
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ссылки восстановления — Режим дня</title>
<style>${PAGE_STYLE}</style>
</head>
<body>
<main>
  <h1>Ссылки восстановления пароля</h1>
  <p>Почтового сервера у приложения нет, поэтому ссылки восстановления пароля складываются здесь. Клик по ссылке выделяет её целиком: скопируйте её и откройте там, где нужен вход, — или отправьте себе на другое устройство.</p>
  <p>Ссылка одноразовая; срок действия — под каждой ссылкой. Свежие письма сверху, показаны последние ${OUTBOX_PAGE_LIMIT}.</p>
${list}
</main>
</body>
</html>
`;
}

export interface OutboxPageDependencies {
  /** Каталог «писем» — ссылок восстановления. */
  readonly outboxDir: string;
  /** Срок ссылки восстановления: по нему считается, действует ли ссылка. */
  readonly recoveryTtlMs: number;
  /** Часы сервера. */
  readonly now: () => Date;
}

/** Заголовки страницы: не кэшируется (в ней токены), без скриптов и не во фрейме. */
const PAGE_HEADERS: Readonly<Record<string, string>> = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
};

/**
 * Обработчик GET /api/outbox — страница последних писем. Не с этого компьютера —
 * ApiError local_only: единый обработчик ошибок превращает её в ответ 403 JSON.
 */
export function createOutboxPage(deps: OutboxPageDependencies): RequestHandler {
  return async (req, res) => {
    if (!isLocalRequest(requestSource(req))) {
      throw new ApiError('local_only');
    }
    const letters = await readOutbox(deps.outboxDir, deps.recoveryTtlMs);
    // Не res.send: он ставит ETag, а у страницы с токенами не должно быть и валидатора кэша.
    const page = renderOutboxPage(letters, deps.now());
    res.set({ ...PAGE_HEADERS, 'Content-Length': String(Buffer.byteLength(page)) }).status(200).type('html').end(page);
  };
}
