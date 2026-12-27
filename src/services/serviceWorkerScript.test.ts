// @vitest-environment node
// Логика service worker выполняется в изолированном контексте vm с фейковыми caches и fetch —
// детерминированно, но на настоящих Request и Response из Node (в happy-dom они подменены).
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const ORIGIN = 'https://example.test';
const PAGE = `${ORIGIN}/home-flow/`;
const WORKER = new URL(`${PAGE}sw.js`);
const SW_SOURCE = readFileSync(fileURLToPath(new URL('../../public/sw.js', import.meta.url)), 'utf8');
const PUBLIC_DIR = fileURLToPath(new URL('../../public/', import.meta.url));

/** Все файлы public/, кроме самого service worker, с адресами относительно каталога приложения. */
function publicFiles(dir = PUBLIC_DIR, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    return entry.isDirectory() ? publicFiles(`${dir}/${entry.name}`, rel) : [rel];
  });
}

/**
 * Оболочка: обе страницы сборки и все файлы public/, кроме самого service worker
 * и снимков манифеста (screenshots/) — они не кэшируются.
 */
const SHELL: string[] = [
  './',
  './index.html',
  './plan.html',
  ...publicFiles()
    .filter((file) => file !== 'sw.js' && !file.startsWith('screenshots/'))
    .map((file) => `./${file}`),
];

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Кэш в памяти: ключ — адрес; относительные адреса разрешаются от скрипта, как в Cache API.
 * Как настоящий Cache API при каждом чтении выдаёт новый ответ с непрочитанным телом.
 */
class FakeCache {
  readonly entries = new Map<string, Response>();

  readonly match = vi.fn(async (key: string): Promise<Response | undefined> =>
    this.entries.get(new URL(key, WORKER).href)?.clone(),
  );

  readonly put = vi.fn(async (key: string, response: Response): Promise<void> => {
    this.entries.set(new URL(key, WORKER).href, response.clone());
  });
}

class FakeCaches {
  readonly stores = new Map<string, FakeCache>();

  readonly open = vi.fn(async (name: string): Promise<FakeCache> => {
    let store = this.stores.get(name);
    if (!store) {
      store = new FakeCache();
      this.stores.set(name, store);
    }
    return store;
  });

  readonly keys = vi.fn(async (): Promise<string[]> => [...this.stores.keys()]);

  readonly delete = vi.fn(async (name: string): Promise<boolean> => this.stores.delete(name));
}

interface SwEvent {
  /** Запрос, какой видит service worker: метод, адрес и режим. */
  request?: { method: string; url: string; mode?: string };
  waitUntil(promise: Promise<unknown>): void;
  respondWith(promise: Promise<Response>): void;
}

type Listener = (event: SwEvent) => void;

interface Worker {
  caches: FakeCaches;
  fetchMock: Mock<(request: Request) => Promise<Response>>;
  skipWaiting: Mock<() => Promise<void>>;
  claim: Mock<() => Promise<void>>;
  /** Вызывает событие install и дожидается его завершения. */
  install(): Promise<void>;
  /** Вызывает событие activate и дожидается его завершения. */
  activate(): Promise<void>;
  /** Вызывает событие fetch; undefined — service worker оставил запрос браузеру. */
  fetch(request: { method: string; url: string; mode?: string }): Promise<Response | undefined>;
}

/** Запускает public/sw.js в изолированном контексте с фейковым окружением. */
function startWorker(): Worker {
  const listeners = new Map<string, Listener>();
  const caches = new FakeCaches();
  const fetchMock = vi.fn<(request: Request) => Promise<Response>>(async () => new Response('network'));
  const skipWaiting = vi.fn<() => Promise<void>>();
  const claim = vi.fn<() => Promise<void>>();
  const self = {
    location: WORKER,
    addEventListener(type: string, listener: Listener) {
      listeners.set(type, listener);
    },
    skipWaiting,
    clients: { claim },
  };
  // В браузере относительный адрес в Request разрешается от URL скрипта worker'а, в Node база
  // неизвестна — поэтому контекст получает конструктор, который разрешает адреса сам.
  function contextRequest(input: string, init?: RequestInit): Request {
    return new Request(new URL(input, WORKER).href, init);
  }
  vm.runInContext(
    SW_SOURCE,
    vm.createContext({ self, caches, fetch: fetchMock, URL, Request: contextRequest, Response }),
  );

  const listener = (type: string): Listener => {
    const found = listeners.get(type);
    if (!found) throw new Error(`service worker не подписался на «${type}»`);
    return found;
  };
  /** Вызывает обработчик события и дожидается всех promise, которые он передал браузеру. */
  const fire = async (type: string, event: Partial<SwEvent> = {}): Promise<void> => {
    const pending: Promise<unknown>[] = [];
    listener(type)({
      ...event,
      waitUntil: (promise) => pending.push(promise),
      respondWith: (promise) => pending.push(promise),
    });
    await Promise.all(pending);
  };

  return {
    caches,
    fetchMock,
    skipWaiting,
    claim,
    install: () => fire('install', {}),
    activate: () => fire('activate', {}),
    async fetch(request) {
      let response: Promise<Response> | undefined;
      listener('fetch')({
        request,
        waitUntil: () => undefined,
        respondWith: (promise) => {
          response = promise;
        },
      });
      return response;
    },
  };
}

/** Единственное хранилище service worker, если оно создано. */
function store(worker: Worker): FakeCache | undefined {
  return [...worker.caches.stores.values()][0];
}

describe('public/sw.js', () => {
  it('install: caches the whole app shell and activates immediately', async () => {
    const worker = startWorker();

    await worker.install();

    expect([...worker.caches.stores.keys()]).toEqual(['home-flow-v1']);
    expect([...(store(worker)?.entries.keys() ?? [])].sort()).toEqual(
      SHELL.map((href) => new URL(href, WORKER).href).sort(),
    );
    expect(worker.fetchMock.mock.calls.every(([request]) => request.cache === 'reload')).toBe(true);
    expect(worker.skipWaiting).toHaveBeenCalledTimes(1);
  });

  it('install: fails and stays inactive when a shell file is unavailable', async () => {
    const worker = startWorker();
    worker.fetchMock.mockResolvedValue(new Response('not found', { status: 404 }));

    await expect(worker.install()).rejects.toThrow('не удалось скачать');

    expect(worker.skipWaiting).not.toHaveBeenCalled();
  });

  it('activate: removes other caches and takes control of open pages', async () => {
    const worker = startWorker();
    worker.caches.stores.set('home-flow-v0', new FakeCache());
    worker.caches.stores.set('home-flow-v1', new FakeCache());

    await worker.activate();

    expect([...worker.caches.stores.keys()]).toEqual(['home-flow-v1']);
    expect(worker.claim).toHaveBeenCalledTimes(1);
  });

  it('fetch: a non-GET request is left to the browser', async () => {
    const worker = startWorker();

    await expect(worker.fetch({ method: 'POST', url: PAGE })).resolves.toBeUndefined();

    expect(worker.fetchMock).not.toHaveBeenCalled();
  });

  it('fetch: API requests of the same origin go straight to the network and are never cached', async () => {
    const worker = startWorker();
    await worker.install();
    const cachedBefore = store(worker)?.entries.size ?? 0;

    // Приложение лежит в подкаталоге, API — в корне того же origin.
    await expect(worker.fetch({ method: 'GET', url: `${ORIGIN}/api/auth/session` })).resolves.toBeUndefined();
    await expect(worker.fetch({ method: 'GET', url: `${ORIGIN}/api/users/user-alice/config` })).resolves.toBeUndefined();
    await expect(worker.fetch({ method: 'POST', url: `${ORIGIN}/api/auth/login` })).resolves.toBeUndefined();
    await expect(worker.fetch({ method: 'PUT', url: `${ORIGIN}/api/users/user-alice/config` })).resolves.toBeUndefined();

    // Скачивалась только оболочка (при установке); ответ API в кэш не попал.
    expect(worker.fetchMock).toHaveBeenCalledTimes(SHELL.length);
    expect(store(worker)?.entries.size).toBe(cachedBefore);
    expect([...(store(worker)?.entries.keys() ?? [])].some((key) => new URL(key).pathname.startsWith('/api/'))).toBe(false);
  });

  it('fetch: requests to other origins are left to the network and are never cached', async () => {
    const worker = startWorker();

    await expect(worker.fetch({ method: 'GET', url: 'https://other.test/x.png' })).resolves.toBeUndefined();
    await expect(worker.fetch({ method: 'POST', url: 'https://other.test/api/auth/login' })).resolves.toBeUndefined();

    expect(worker.fetchMock).not.toHaveBeenCalled();
    expect(worker.caches.open).not.toHaveBeenCalled();
    expect(worker.caches.stores.size).toBe(0);
  });

  it('fetch: a cache hit answers from the cache and refreshes the copy in the background', async () => {
    const worker = startWorker();
    await worker.install();
    worker.fetchMock.mockResolvedValue(new Response('fresh'));

    const response = await worker.fetch({ method: 'GET', url: `${PAGE}?tab=todo`, mode: 'navigate' });

    // Отвечает сразу кэшированной копией; параметры адреса на ключ не влияют.
    expect(await response?.text()).toBe('network');
    await flush();
    expect(await store(worker)?.entries.get(PAGE)?.text()).toBe('fresh');
    expect([...(store(worker)?.entries.keys() ?? [])].some((key) => key.includes('?'))).toBe(false);
  });

  it('fetch: a cache miss takes the network and stores the answer', async () => {
    const worker = startWorker();
    const url = `${PAGE}missing/asset.png`;

    const response = await worker.fetch({ method: 'GET', url });

    expect(await response?.text()).toBe('network');
    await flush();
    expect(await store(worker)?.entries.get(url)?.text()).toBe('network');
    const [request] = worker.fetchMock.mock.calls[0] ?? [];
    expect(request?.cache).toBe('no-cache');
  });

  it('fetch: an error response is passed through but not cached', async () => {
    const worker = startWorker();
    worker.fetchMock.mockResolvedValue(new Response('not found', { status: 404 }));

    const response = await worker.fetch({ method: 'GET', url: `${PAGE}missing.txt` });

    expect(response?.status).toBe(404);
    await flush();
    expect(store(worker)?.entries.size ?? 0).toBe(0);
  });

  it('fetch: offline answers from the cache, and a navigation gets the shell', async () => {
    const worker = startWorker();
    await worker.install();
    worker.fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const known = await worker.fetch({ method: 'GET', url: `${PAGE}?tab=todo`, mode: 'navigate' });
    const unknown = await worker.fetch({ method: 'GET', url: `${PAGE}nowhere`, mode: 'navigate' });

    expect(await known?.text()).toBe('network');
    expect(await unknown?.text()).toBe('network');
  });

  it('fetch: offline without any copy answers 504', async () => {
    const worker = startWorker();
    worker.fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const response = await worker.fetch({ method: 'GET', url: `${PAGE}missing.txt` });

    expect(response?.status).toBe(504);
  });
});
