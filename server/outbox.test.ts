// @vitest-environment node
// Страница «почтового ящика»: доступ только с этого компьютера (адреса соединения и заголовки
// задаются тестом), чтение писем из временного каталога и разметка страницы — экранирование
// и срок действия ссылки.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { expiryStatus, isLocalHostName, isLocalRequest, OUTBOX_PAGE_LIMIT, readOutbox, renderOutboxPage } from './outbox.ts';
import type { OutboxLetter, RequestSource } from './outbox.ts';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const CREATED_AT = '2026-12-25T10:00:00.000Z';
const CREATED_AT_MS = Date.parse(CREATED_AT);

/** Запрос с адреса соединения remoteAddress; Host по умолчанию локальный. */
function source(
  remoteAddress: string | undefined,
  headers: Readonly<Record<string, string | string[] | undefined>> = { host: 'localhost:4173' },
): RequestSource {
  return { remoteAddress, headers };
}

const dirs: string[] = [];

/** Новый временный каталог outbox. */
function outbox(): string {
  const dir = mkdtempSync(join(tmpdir(), 'home-flow-outbox-'));
  dirs.push(dir);
  return dir;
}

/** Пишет в каталог файл письма (или что угодно — для неподходящих файлов). */
function write(dir: string, name: string, content: unknown): void {
  writeFileSync(join(dir, name), typeof content === 'string' ? content : JSON.stringify(content), 'utf8');
}

/** Текст письма в файле — как его пишет mailbox.ts. */
function letterFile(email: string, createdAt: string, link = `http://localhost:4173/api/auth/recovery/token-${email}`): string {
  return `${JSON.stringify({ email, link, createdAt }, null, 2)}\n`;
}

/** Письмо уже прочитанным — для страницы. */
function letter(overrides: Partial<OutboxLetter> = {}): OutboxLetter {
  return {
    name: '2026-12-25T10-00-00-000Z-000001.json',
    email: 'alice@example.test',
    link: 'http://localhost:4173/api/auth/recovery/token?redirect_to=%2F',
    createdAt: CREATED_AT,
    createdAtMs: CREATED_AT_MS,
    expiresAtMs: CREATED_AT_MS + HOUR_MS,
    ...overrides,
  };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('доступ к странице «почтового ящика»', () => {
  it('is allowed for a connection from this computer: loopback address and local Host', () => {
    for (const [address, host] of [
      ['127.0.0.1', 'localhost:4173'],
      ['127.0.0.1', '127.0.0.1:4173'],
      ['127.0.0.1', 'LOCALHOST'],
      ['127.0.0.1', ' localhost:4173 '],
      ['::1', '[::1]:4173'],
      ['::ffff:127.0.0.1', 'localhost:4173'],
      ['::ffff:7f00:1', '127.0.0.1'],
      ['127.0.0.2', '127.0.0.2:4173'],
    ] as const) {
      expect(isLocalRequest(source(address, { host })), `${address} / ${host}`).toBe(true);
    }
  });

  it('is denied for a connection from another address or without one', () => {
    for (const address of ['192.168.1.5', '10.0.0.8', '::ffff:192.168.1.5', 'fe80::1', '0.0.0.0', '']) {
      expect(isLocalRequest(source(address)), address).toBe(false);
    }
    expect(isLocalRequest(source(undefined))).toBe(false);
  });

  it('is denied when Host is not a local name — a foreign name pointing at 127.0.0.1 does not pass', () => {
    for (const host of ['home.example', 'home.example:4173', 'amber-0478.a.tuna.free', '192.168.1.5:4173', 'localhost.example', 'example.localhost', '127.0.0.1.example', '127.0.0.1.', '[::1', '']) {
      expect(isLocalRequest(source('127.0.0.1', { host })), host).toBe(false);
    }
    // Host отсутствует или повторён — тоже не проходит.
    expect(isLocalRequest(source('127.0.0.1', {}))).toBe(false);
    expect(isLocalRequest(source('127.0.0.1', { host: ['localhost:4173', 'evil.example'] }))).toBe(false);
  });

  it('is denied behind a proxy or a tunnel: any X-Forwarded-* or Forwarded header, even from loopback', () => {
    for (const name of ['x-forwarded-host', 'x-forwarded-for', 'x-forwarded-proto', 'X-Forwarded-Host', 'forwarded', 'Forwarded']) {
      expect(isLocalRequest(source('127.0.0.1', { host: 'localhost:4173', [name]: 'for=192.168.1.5' })), name).toBe(false);
    }
    // Прочие заголовки браузера мешать не должны.
    expect(isLocalRequest(source('127.0.0.1', { host: 'localhost:4173', accept: 'text/html', 'sec-fetch-mode': 'navigate' }))).toBe(true);
  });

  it('the local name of the Host is recognised for the address printed at start', () => {
    for (const host of ['localhost', 'localhost:4173', '127.0.0.1', '127.0.0.1:4173', '[::1]', '[::1]:4173', 'LOCALHOST:4173']) {
      expect(isLocalHostName(host), host).toBe(true);
    }
    for (const host of ['example', 'amber-0478.a.tuna.free', '192.168.1.5', '0.0.0.0', '::1', '']) {
      expect(isLocalHostName(host), host).toBe(false);
    }
  });
});

describe('чтение писем из outbox', () => {
  it('no directory yet, or an empty one — no letters', async () => {
    expect(await readOutbox(join(outbox(), 'outbox'), HOUR_MS)).toEqual([]);
    expect(await readOutbox(outbox(), HOUR_MS)).toEqual([]);
  });

  it('reads the letters newest first and computes the expiry from the term of the link', async () => {
    const dir = outbox();
    write(dir, '2026-12-25T10-00-00-000Z-000001.json', letterFile('alice@example.test', CREATED_AT));
    write(dir, '2026-12-25T12-30-00-000Z-000002.json', letterFile('bob@example.test', '2026-12-25T12:30:00.000Z', 'https://tuna.free/api/auth/recovery/t?redirect_to=%2F'));

    const letters = await readOutbox(dir, 30 * MINUTE_MS);

    expect(letters).toEqual([
      {
        name: '2026-12-25T12-30-00-000Z-000002.json',
        email: 'bob@example.test',
        link: 'https://tuna.free/api/auth/recovery/t?redirect_to=%2F',
        createdAt: '2026-12-25T12:30:00.000Z',
        createdAtMs: Date.parse('2026-12-25T12:30:00.000Z'),
        expiresAtMs: Date.parse('2026-12-25T12:30:00.000Z') + 30 * MINUTE_MS,
      },
      expect.objectContaining({ email: 'alice@example.test', createdAt: CREATED_AT, expiresAtMs: CREATED_AT_MS + 30 * MINUTE_MS }),
    ]);
  });

  it('skips files that are not letters: other extensions, broken JSON, wrong shape, wrong date, directories', async () => {
    const dir = outbox();
    write(dir, '2026-12-25T10-00-00-000Z-000001.json', letterFile('alice@example.test', CREATED_AT));
    write(dir, 'notes.txt', letterFile('carol@example.test', CREATED_AT));
    write(dir, 'broken.json', '{');
    write(dir, 'array.json', ['alice@example.test']);
    write(dir, 'no-link.json', { email: 'dave@example.test', createdAt: CREATED_AT });
    write(dir, 'no-email.json', { link: 'http://localhost/', createdAt: CREATED_AT });
    write(dir, 'wrong-types.json', { email: 42, link: 'http://localhost/', createdAt: CREATED_AT });
    write(dir, 'wrong-date.json', { email: 'erin@example.test', link: 'http://localhost/', createdAt: 'yesterday' });
    mkdirSync(join(dir, 'folder.json'));

    const letters = await readOutbox(dir, HOUR_MS);

    expect(letters.map((item) => item.email)).toEqual(['alice@example.test']);
  });

  it('letters of one millisecond go by file name — the later one first', async () => {
    const dir = outbox();
    write(dir, '2026-12-25T10-00-00-000Z-000002.json', letterFile('bob@example.test', CREATED_AT));
    write(dir, '2026-12-25T10-00-00-000Z-000001.json', letterFile('alice@example.test', CREATED_AT));

    const letters = await readOutbox(dir, HOUR_MS);

    expect(letters.map((item) => item.email)).toEqual(['bob@example.test', 'alice@example.test']);
  });

  it('shows no more than the limit — the newest ones', async () => {
    const dir = outbox();
    const total = OUTBOX_PAGE_LIMIT + 10;
    for (let index = 0; index < total; index += 1) {
      const createdAt = new Date(CREATED_AT_MS + index * MINUTE_MS).toISOString();
      write(dir, `${createdAt.replace(/[:.]/g, '-')}-${String(index + 1).padStart(6, '0')}.json`, letterFile(`user${index}@example.test`, createdAt));
    }

    const letters = await readOutbox(dir, HOUR_MS);

    expect(letters).toHaveLength(OUTBOX_PAGE_LIMIT);
    expect(letters[0]?.email).toBe(`user${total - 1}@example.test`);
    expect(letters.at(-1)?.email).toBe(`user${total - OUTBOX_PAGE_LIMIT}@example.test`);
    expect(await readOutbox(dir, HOUR_MS, 3)).toHaveLength(3);
  });
});

describe('страница «почтового ящика»', () => {
  const now = new Date(2026, 11, 25, 9, 17);

  it('without letters says there are none and how to get one', () => {
    const page = renderOutboxPage([], now);

    expect(page).toContain('Писем пока нет');
    expect(page).not.toContain('<ul');
  });

  it('shows the letter: the email, the link as text, the moment and the term of the link', () => {
    const item = letter({ expiresAtMs: new Date(2026, 11, 25, 10, 0).getTime() });

    const page = renderOutboxPage([item], now);

    expect(page).toContain('<span class="email">alice@example.test</span>');
    expect(page).toContain(`<code class="link">${item.link}</code>`);
    expect(page).toContain('<time datetime="2026-12-25T10:00:00.000Z">');
    expect(page).toContain('Срок до 10:00 (ещё 43 мин)');
    expect(page).toContain('class="letter"');
    // Ссылка не кликабельна: открытие потратило бы одноразовый токен.
    expect(page).not.toContain('<a ');
  });

  it('shows the email and the link as text: markup characters are escaped', () => {
    const page = renderOutboxPage(
      [letter({ email: '<b>@example.test', link: 'http://localhost:4173/?a="1"&b=<script>alert(1)</script>&apos;' })],
      now,
    );

    expect(page).not.toContain('<b>@example.test');
    expect(page).not.toContain('<script');
    expect(page).toContain('<span class="email">&lt;b&gt;@example.test</span>');
    expect(page).toContain('&quot;1&quot;&amp;b=&lt;script&gt;alert(1)&lt;/script&gt;&amp;apos;');
  });

  it('an expired letter is marked and says the term is over', () => {
    const page = renderOutboxPage([letter()], new Date(CREATED_AT_MS + HOUR_MS));

    expect(page).toContain('class="letter expired"');
    expect(page).toContain('Срок вышел');
    expect(page).not.toContain('Срок до');
  });

  it('lists the letters in the order given — the first one is the newest', () => {
    const older = letter({ email: 'bob@example.test', expiresAtMs: 1 });
    const page = renderOutboxPage([letter(), older], now);

    const alice = page.indexOf('alice@example.test');
    const bob = page.indexOf('bob@example.test');
    expect(alice).toBeGreaterThan(0);
    expect(bob).toBeGreaterThan(alice);
  });
});

describe('срок действия ссылки', () => {
  const expiresAtMs = new Date(2026, 11, 25, 10, 0).getTime();
  const item = letter({ expiresAtMs });

  it('while the link is valid: until when and how many minutes are left', () => {
    expect(expiryStatus(item, new Date(2026, 11, 25, 9, 17))).toBe('Срок до 10:00 (ещё 43 мин)');
    expect(expiryStatus(item, new Date(2026, 11, 25, 9, 0))).toBe('Срок до 10:00 (ещё 60 мин)');
    expect(expiryStatus(item, new Date(expiresAtMs - MINUTE_MS + 1))).toBe('Срок до 10:00 (ещё 1 мин)');
  });

  it('from the moment of expiry on: the term is over', () => {
    for (const moment of [expiresAtMs, expiresAtMs + 1, expiresAtMs + HOUR_MS]) {
      expect(expiryStatus(item, new Date(moment))).toBe('Срок вышел');
    }
  });
});
