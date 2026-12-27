// Service worker приложения «Режим дня»: кэширует оболочку приложения и отдаёт её без сети.
//
// Стратегия — stale-while-revalidate: ответ берётся из кэша, а в фоне обновляется из сети,
// поэтому следующая загрузка показывает свежую версию. Новая версия service worker вступает
// в силу сразу (skipWaiting + clients.claim): страница — один самодостаточный документ,
// смешения версий скриптов и стилей не бывает.
'use strict';

// Имя кэша. Когда меняется состав PRECACHE или правила кэширования, меняется и сам этот файл —
// браузер переустанавливает service worker и заново складывает оболочку, а чужие кэши
// удаляются при активации.
const CACHE = 'home-flow-v1';

// Оболочка приложения: service worker скачивает её при установке и хранит в кэше.
// Адреса относительные — от каталога service worker, поэтому приложение работает из любого подкаталога.
// Снимки из манифеста (screenshots/) сюда не входят: браузеру они нужны один раз — при установке.
const PRECACHE = [
  './',
  './index.html',
  './plan.html',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/shortcut-todo-96.png',
  './icons/shortcut-daily-96.png',
  './icons/shortcut-shopping-96.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        Promise.all(
          PRECACHE.map((href) =>
            fetch(new Request(href, { cache: 'reload' })).then((response) => {
              if (!response.ok) throw new Error(`не удалось скачать ${href}: HTTP ${response.status}`);
              return cache.put(href, response);
            }),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  // Запросы API своего origin не перехватываются: ответ сервера всегда свежий. Иначе
  // service worker закэшировал бы GET /api/... (стратегия ниже кэширует всё удачное) и
  // приложение читало бы устаревшую конфигурацию.
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(respond(request));
});

/** Ключ кэша — адрес без параметров: страница одна и та же при любом `?tab=`. */
function cacheKey(request) {
  const url = new URL(request.url);
  url.search = '';
  return url.href;
}

async function respond(request) {
  const cache = await caches.open(CACHE);
  const key = cacheKey(request);
  const cached = await cache.match(key);
  // no-cache — переспрашиваем у сервера, минуя HTTP-кэш браузера: страница на хостинге
  // кэшируется на минуты, а здесь важно узнать о новой версии как можно раньше.
  const network = fetch(new Request(request.url, { cache: 'no-cache' }))
    .then((response) => {
      if (response.ok) cache.put(key, response.clone()).catch(() => undefined);
      return response;
    })
    .catch(() => undefined);
  return (cached ?? (await network)) ?? offlineResponse(cache, request);
}

/** Без сети и без кэша: страницу отдаём из кэшированной оболочки, прочее — ошибкой 504. */
async function offlineResponse(cache, request) {
  if (request.mode === 'navigate') {
    const shell = await cache.match(new URL('./', self.location).href);
    if (shell) return shell;
  }
  return new Response('', { status: 504, statusText: 'Gateway Timeout' });
}
