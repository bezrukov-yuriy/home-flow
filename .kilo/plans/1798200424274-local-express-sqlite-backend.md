# Локальный бэкенд: Express + node:sqlite на порту 4173 (один туннель)

## Для человека: что изменится и как это будет работать

**Что сейчас не так.** Страница открывается у вас, но вход в аккаунт и сохранение расписания, задач и покупок уходят в чужой сервис Supabase в интернете. Данные лежат не у вас, и работать это может только с доступом к чужому серверу.

**Что будет после.** На вашей машине появляется небольшая программа-сервер. Она делает две вещи сразу: показывает само приложение по адресу `http://localhost:4173/` и принимает вход с сохранением данных, складывая их в файл базы `data/home-flow.db` рядом с проектом. Внешних сервисов не остаётся — всё в одной папке.

**Как пользоваться.**

- Запуск прежний: `npm run start`, затем открыть `http://localhost:4173/`.
- Туннель прежний и один — на порт 4173. Если открыть адрес туннеля с телефона или другого компьютера, вход и синхронизация работают так же: приложение и сервер живут по одному адресу.
- Окно входа, меню аккаунта и статус синхронизации выглядят и работают как раньше.
- Первый раз нужно зарегистрироваться заново: прежние аккаунты были в облаке. Данные при этом не пропадают — они уже лежат в браузере. Перенести их на другое устройство можно как прежде: кнопками «Сохранить конфигурацию в файл» и «Загрузить конфигурацию из файла» либо просто войти на обоих устройствах.

**Как это работает изо дня в день.**

- Регистрация: email и пароль от 6 символов — сразу вход, письмо подтверждать не нужно.
- Вход сохраняется 30 дней и продлевается при каждом использовании. Перезапуск сервера или компьютера из аккаунта не выкидывает.
- После входа расписание, задачи и покупки копируются на ваш сервер и появляются на другом устройстве после входа на нём.
- Забыли пароль: нажали «Забыли пароль?» в приложении — ссылка появилась в окне терминала, где запущен сервер (и сохранилась в папку `data/outbox/`). Открыли ссылку в браузере, задали новый пароль. Ссылка одноразовая и живёт 1 час. Ссылку придётся брать из терминала, а не из приложения: сервер через туннель виден из интернета, и ссылка внутри приложения позволила бы любому захватить любой аккаунт.
- Сервер выключен: приложение в браузере работает как прежде, всё остаётся на месте. При попытке войти будет «Нет соединения с сервером». Запустили сервер — нажали «Повторить» в меню аккаунта.

**Где лежат данные и как сделать копию.** Всё в папке `data/`: `home-flow.db` — аккаунты и сохранённые данные, `outbox/` — созданные ссылки восстановления. Пароли хранятся не открытым текстом, а в необратимом виде. Копия на всякий случай: остановить сервер (Ctrl+C) и скопировать `data/home-flow.db`. Потеряли файл — потеряли аккаунты и серверные копии; то, что лежит в браузерах, останется.

**Безопасность.** По умолчанию сервер принимает соединения только с этой машины: из интернета к нему ведёт один туннель. Команда `npm run serve -- --host` открывает его устройствам в локальной сети. Каждый пользователь видит только свои данные. После 10 неверных попыток входа за минуту следует пауза.

**Что изменится в репозитории.** Уйдут упоминания Supabase и автоматическая публикация на GitHub Pages (страница на github.io обновляться перестанет). Появятся папка `server/` с кодом сервера и папка `data/` (в git не попадает). Папка `dist/` остаётся.

**Требование.** Node.js 24 или новее (на этой машине — 24.21). Ничего дополнительно устанавливать не нужно: Express ставится командой `npm install` вместе с проектом, база данных встроена в сам Node.js.

Технические детали — в разделах 1–12 ниже.

## 1. Цель и решения

Сейчас `npm run start` поднимает `vite preview` на 4173 и отдаёт только статику; аккаунт и синхронизация ходят в облако Supabase (`https://othrgtwctiqpajoevqxn.supabase.co`, адрес зашит в `src/services/supabaseClient.ts`; файла `.env` нет). Цель — чтобы бэкенд и база жили локально, на том же порту 4173, что и фронтенд, и в туннель шёл один адрес.

Принятые решения:

| Вопрос | Решение |
| --- | --- |
| Стек | Express 5 + собственный REST API; `@supabase/supabase-js` удаляется, совместимость с облаком не нужна |
| База | Встроенный `node:sqlite` (Node ≥ 24), файл `data/home-flow.db` |
| Язык сервера | TypeScript в `server/`, запускается напрямую `node server/index.ts` (type stripping стабилен с Node 24.12), без сборки |
| Пароли | `crypto.scrypt` (встроенный), минимум 6 символов — как `MIN_PASSWORD_LENGTH` |
| Сессии | Случайные bearer-токены в таблице `sessions`, 30 дней с продлением; без JWT и refresh-токенов |
| Письма | Почтового сервера нет: регистрация сразу входит в аккаунт; ссылка восстановления печатается в консоль и пишется в `data/outbox/` |
| GitHub Pages | Публикация убирается (`.github/workflows/deploy.yml`), `dist/` остаётся в репозитории |
| Данные из облака | Не переносятся: регистрация заново, данные переносятся файлом конфигурации |

Проверенные факты: локальный Node 24.21.0; Express 5.3.0 (Node ≥ 18); `node:sqlite` — release candidate с 24.15, без флага с 22.13; Vite 8 требует Node `^20.19.0 || >=22.12.0` (строже наш `>=24`).

## 2. Целевая архитектура

```
браузер (localhost:4173, адрес в сети, туннель)
   │  статика: /, /plan.html, /sw.js, /icons…
   │  API:    /api/...  (тот же origin — CORS не нужен, туннель один)
   ▼
Express (server/index.ts) ── порт 4173
   ├── express.static(dist/)
   ├── /api/auth/*        регистрация, вход, выход, сессия, восстановление пароля
   ├── /api/users/:id/config   чтение и запись конфигурации (только своей)
   └── node:sqlite ── data/home-flow.db   (WAL, внешние ключи)
```

Фронтенд ходит по относительному адресу `/api` — он автоматически верен и для localhost, и для адреса в сети, и для случайного имени туннеля. Переменных сборки больше нет: `.env.example` и `VITE_SUPABASE_*` удаляются.

## 3. REST API

JSON в запросе и ответе. Сессия — заголовок `Authorization: Bearer <token>`. Ошибка всегда `{ "code": "<код>", "message": "<текст>" }`.

| Метод и путь | Кто | Тело | Успех | Ошибки |
| --- | --- | --- | --- | --- |
| `POST /api/auth/signup` | — | `{email, password}` | 201 `{token, expiresAt, user:{id,email}}` | 400 `email_address_invalid`, 422 `weak_password`, 409 `user_already_exists`, 429 `over_request_rate_limit` |
| `POST /api/auth/login` | — | `{email, password}` | 200 `{token, expiresAt, user}` | 400 `invalid_credentials`, 429 `over_request_rate_limit` |
| `POST /api/auth/logout` | сессия | — | 204 | 401 `invalid_token` |
| `GET /api/auth/session` | сессия | — | 200 `{expiresAt, user}`, продлевает сессию | 401 `invalid_token` |
| `POST /api/auth/recover` | — | `{email, redirectTo}` | 200 `{}` всегда (не раскрывает существование email) | 400 `email_address_invalid`, 400 `invalid_redirect_to`, 429 |
| `GET /api/auth/recovery/:token?redirect_to=` | ссылка | — | 302 → `<redirect_to>#recovery=<sessionToken>&uid=<id>&email=<email>` | 410 HTML «Ссылка недействительна или устарела» |
| `PUT /api/auth/password` | сессия | `{password}` | 204; остальные сессии пользователя отозваны | 422 `weak_password`, 401 |
| `GET /api/users/:id/config` | своя сессия | — | 200 `{config, updatedAt}` или `{config: null, updatedAt: null}` | 401, 403 `forbidden` (чужой `id`) |
| `PUT /api/users/:id/config` | своя сессия | `{config}` | 200 `{updatedAt}` | 401, 403, 413 |

Правила сервера:

- Коды `invalid_credentials`, `user_already_exists`, `weak_password`, `email_address_invalid`, `over_request_rate_limit` совпадают с `MESSAGE_BY_CODE` в `src/domain/auth.ts` — русские тексты ошибок не меняются. `src/domain/auth.ts` логически не трогается (только комментарий про Supabase).
- Email нормализуется: `trim().toLowerCase()`, уникальный. `id` пользователя — `crypto.randomUUID()`. Время — ISO-строки UTC.
- Восстановление: одноразовый токен, срок 1 час. Ссылка строится от origin адреса страницы: `<origin(redirectTo)>/api/auth/recovery/<token>?redirect_to=<encodeURIComponent(redirectTo)>` — поэтому через туннель ссылка ведёт на адрес туннеля. «Письмо» = запись `data/outbox/<ISO-время>.json` `{email, link, createdAt}` + строка в консоль. Токен в якоре редиректа — полноценная сессия: кто открыл ссылку, тот вошёл в аккаунт (так же работала ссылка Supabase); якорь из адреса убирается приложением сразу после чтения.
- `redirectTo` принимается, только если его host совпадает с заголовком `Host` (или `X-Forwarded-Host`) запроса; иначе для `/recover` — 400, для `/recovery/:token` — редирект на `/`. Защита от открытого редиректа.
- Ограничение попыток: в памяти, ключ `<ip>|<email>`, 10 попыток в 60 секунд на `signup`, `login`, `recover`; сверх — 429 `over_request_rate_limit` + `Retry-After`. За туннелем все запросы с одного адреса — лимит фактически на email.
- Тело запроса: `express.json({ limit: '1mb' })`; неверный JSON → 400 `invalid_json`. Неизвестный `/api/*` → 404 JSON `not_found`. Прочее исключение → 500 JSON `internal` (без стека в ответе, стек в консоль). Поля тела проверяются по типам во время выполнения; `any`, `!`, `@ts-ignore` запрещены правилами проекта.
- Пароль: `scrypt` N=16384, r=8, p=1, соль 16 байт, ключ 64 байта; в базе строка `scrypt$16384$8$1$<salt base64url>$<hash base64url>`; проверка — `timingSafeEqual`. Асинхронный `scrypt`, чтобы не блокировать цикл событий.
- Токены: 32 случайных байта в base64url; в базе только sha256-хэш. Сессия продлевается, когда до истечения меньше 29 дней (не больше одной записи в день). Просроченные сессии и токены восстановления удаляются при запуске и раз в час (`setInterval(...).unref()`).
- Статика: `express.static(dist/)`; если `dist/` нет — при запуске предупреждение, на `/` ответ 503 с подсказкой собрать (`npm run build`). Неизвестный путь вне `/api` → 404 текстом.
- Привязка: `127.0.0.1:4173`; `npm run serve -- --host` → `0.0.0.0` (для устройств в той же сети). Переменные окружения: `PORT`, `HOST`, `DATA_DIR`. Порт занят (`EADDRINUSE`) — понятное сообщение и выход с кодом 1. Пути `dist/`, `data/` считаются от корня проекта через `import.meta.dirname`, а не от текущего каталога. Ctrl+C закрывает сервер и базу.
- Логи: старт (адрес, каталог данных), ошибки, ссылка восстановления. Адреса запросов не логируются (в ссылке восстановления — токен).

## 4. База данных (`data/home-flow.db`, в `.gitignore`)

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS recovery_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS user_configs (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  config TEXT NOT NULL, updated_at TEXT NOT NULL
) STRICT;
```

Подготовленные инструкции (`db.prepare`) создаются один раз при запуске и переиспользуются. Строки SQLite приводятся к типу строки таблицы (`as`) только после SELECT с явным списком столбцов.

## 5. Файлы сервера (`server/`)

| Файл | Ответственность |
| --- | --- |
| `index.ts` | Вход: конфигурация, открытие базы, `createApp`, `listen`, сообщение о старте, обработка SIGINT/SIGTERM |
| `config.ts` | `readServerConfig(env, argv)`: порт, host, `dataDir`, `distDir`, `outboxDir`, `sessionTtlMs` (30 сут), `recoveryTtlMs` (1 ч), лимит попыток |
| `db.ts` | `openDatabase(path)`: PRAGMA, схема, объект подготовленных инструкций; функции доступа к данным (пользователи, сессии, токены восстановления, конфигурации, очистка просроченного); `close()` |
| `passwords.ts` | `hashPassword`, `verifyPassword` |
| `tokens.ts` | `newToken`, `tokenHash` |
| `rateLimit.ts` | `createRateLimiter({max, windowMs})` → `allow(key): boolean` |
| `mailbox.ts` | `deliverRecovery({email, link, createdAt})`: файл в `data/outbox/` и консоль |
| `http.ts` | Коды ошибок, `ApiError`, `sendApiError`, `readBearerToken`, проверка заголовка `Host`/`X-Forwarded-Host`, разбор тела (`unknown` → типизированные поля) |
| `routes/auth.ts` | `/api/auth/*` |
| `routes/config.ts` | `/api/users/:id/config` |
| `app.ts` | `createApp(deps)`: API-роутер → статика → 404 → обработчик ошибок (JSON для `/api`, текст для остального); экспорт для тестов |

Относительные импорты — с расширением `.ts` (`import { openDatabase } from './db.ts'`). Только стираемый синтаксис TypeScript (без `enum` и parameter properties).

## 6. Файлы фронтенда

| Файл | Изменение |
| --- | --- |
| `src/services/http.ts` (новый) | `requestJson(fetch, url, {method, body, token})` → `{ok: true, status, body}` или `{ok: false, error: ServiceError}`. Сеть/таймаут → `network: true`; ответ с ошибкой → `code` и `message` из JSON тела. Сюда переезжают `REQUEST_TIMEOUT_MS` и `withRequestTimeout` из `supabaseClient.ts` |
| `src/services/authService.ts` | Интерфейс `AuthService` и `SignUpResult` без изменений; реализация `createHttpAuthService` вместо `createSupabaseAuthService` |
| `src/services/cloudConfigService.ts` | Интерфейс без изменений; реализация `createHttpCloudConfigService` |
| `src/services/recoveryLink.ts` (новый) | Чтение `#recovery=…&uid=…&email=…` из адреса страницы и очистка якоря через `history.replaceState` |
| `src/main.ts` | Подключение новых сервисов; константы `API_URL = '/api'`, `SESSION_STORAGE_KEY = 'home-flow-session'`; разовая очистка старого ключа `sb-othrgtwctiqpajoevqxn-auth-token` |
| `src/app/createAuthApp.ts` | Текст `AUTH_APP_MESSAGES.resetSent`: ссылка выведена в консоль сервера и сохранена в `data/outbox/` |
| `src/services/supabaseClient.ts`, `supabaseClient.test.ts`, `.env.example` | Удалить |
| `src/vite-env.d.ts` | Оставить только `/// <reference types="vite/client" />` |
| `public/sw.js` | Запросы `GET` своего origin по `/api/` не перехватываются и не кэшируются (сейчас service worker закэшировал бы ответ `GET /api/...` и приложение читало бы устаревшую конфигурацию) |
| `vite.config.ts` | `server.proxy['/api'] = 'http://127.0.0.1:4173'` для `npm run dev`; `test.include` += `server/**/*.test.ts`; комментарий без GitHub Pages |

### Сервис авторизации (HTTP)

В localStorage по ключу `home-flow-session`: `{token, expiresAt (ISO), user:{id,email}}`. Хранилище — интерфейс `SessionStore { read(): string | null; write(text: string): void; remove(): void }`, реализация `createBrowserSessionStore(key, getStorage = () => window.localStorage)` в `authService.ts`; недоступный `localStorage` не ломает приложение, как и у остальных хранилищ.

Зависимости `createHttpAuthService({ baseUrl, store, fetch?, recovery, now? })` и `createHttpCloudConfigService({ baseUrl, fetch?, token, onUnauthorized })`: `fetch` внедряется для тестов, по умолчанию `globalThis.fetch`, обёрнут таймаутом `withRequestTimeout(…, REQUEST_TIMEOUT_MS)`; `now` — для тестов срока действия.

- `getSession()`: сессия из хранилища; просрочена или нет — удалить и вернуть `null`. Без сети.
- Создание сервиса: если в адресе страницы есть параметры восстановления — записать сессию, убрать якорь, запомнить ожидаемое событие.
- `onAuthStateChange(listener)`: добавляет слушателя; ожидаемое событие восстановления отдаёт ему же синхронно (`password-recovery`, открывает окно «Новый пароль»); при первой подписке — фоновая проверка `GET /api/auth/session`: 200 → обновляет `expiresAt`; 401 → удаляет сессию, событие `signed-out`; сеть → ничего. `token-refreshed` не отправляется: приложения сами читают `getSession()` при запуске, а `createCloudSyncApp` реагирует на события только нового пользователя.
- `signUp`, `signIn`: при успехе сессия сохраняется, событие `signed-in`; `needsConfirmation` всегда `false`.
- `signOut()`: удаляет сессию, событие `signed-out`, затем `POST /api/auth/logout` с прежним токеном; ошибки игнорируются (как раньше — выход работает без сети).
- `resetPasswordForEmail(email, redirectTo)`: `POST /api/auth/recover`; `updatePassword(newPassword)`: `PUT /api/auth/password` с текущим токеном.
- Любой 401 от API (включая запросы конфигурации) → сессия удаляется, событие `signed-out`. Для этого `createHttpAuthService` возвращает `AuthService & { token(): string | null; invalidate(): void }`, а сервис конфигурации получает `token` и `onUnauthorized` из `main.ts`.

### Сервис конфигурации (HTTP)

`fetchUserConfig(userId)` → `GET /api/users/<userId>/config` → `{ok: true, config, updatedAt}` (обе `null`, если записи нет). `saveUserConfig(userId, config)` → `PUT /api/users/<userId>/config` с `{config}` → `{ok: true}`. Неудача → `{ok: false, error}`; приложению из кода ошибки нужен только `network`.

## 7. Настройка проекта

- `package.json`: удалить `@supabase/supabase-js`; добавить `express` (`dependencies`) и `@types/express` (`devDependencies`); `engines.node` → `>=24`. Скрипты:
  - `serve`: `node server/index.ts`
  - `build`: `tsc --noEmit && tsc -p tsconfig.server.json && vite build`
  - `typecheck`: `tsc --noEmit && tsc -p tsconfig.server.json`
  - `dev`, `start`, `lint`, `test`, `check` — без изменений
- `tsconfig.server.json` (новый): `include: ["server"]`, `target`/`lib` ES2023, `module` и `moduleResolution` `NodeNext`, `noEmit`, `allowImportingTsExtensions`, `erasableSyntaxOnly`, те же `strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, `skipLibCheck`, `types: ["node"]`.
- `eslint.config.js`: `ignores: ['dist/', 'data/']`; блок для `server/**/*.ts` с глобалами `process`, `console`.
- `.gitignore`: добавить `data/`; обновить комментарий про `dist/`.
- Удалить `.github/` (там только `workflows/deploy.yml`).

## 8. Задачи (по порядку)

1. **Настройка.** Пункт 7. Затем `npm install` один раз; убедиться, что `node_modules/@supabase` исчез, а `express` установлен.
2. **Сервер, сначала тесты.** По порядку: `passwords.test.ts`, `rateLimit.test.ts`, `db.test.ts`, `app.test.ts`. Тесты — `// @vitest-environment node`, база `:memory:` или временный каталог, `createApp(...).listen(0, '127.0.0.1')` и встроенный `fetch` (без supertest). В `app.test.ts` через настоящий HTTP:
   - регистрация → вход → `GET /api/auth/session` → выход; после выхода токен даёт 401;
   - повторная регистрация → 409 `user_already_exists`; короткий пароль → 422 `weak_password`; неверный email → 400; неверный пароль → 400 `invalid_credentials`;
   - конфигурация: пусто (`config: null`) → сохранение → чтение; второй пользователь получает 403 на чужой `id`; без токена 401; тело не-JSON → 400; неизвестный `/api/x` → 404 JSON;
   - восстановление: `recover` всегда 200, в каталоге outbox появился файл со ссылкой; `GET` ссылки с `redirect_to` на host запроса → 302 с `Location` содержащим `#recovery=…&uid=…&email=…`; повторное открытие той же ссылки → 410; `PUT /api/auth/password` → вход со старым паролем 400, с новым 200; другая сессия того же пользователя отозвана;
   - редирект на чужой host → 400 для `recover`;
   - 11 быстрых неудачных входов → 429 `over_request_rate_limit`;
   - статика: файл из временного `dist` отдаётся с верным типом, неизвестный путь → 404 текстом, `GET /../package.json` не отдаёт файл;
   - сессия переживает переоткрытие базы на том же файле (создать базу во временном каталоге, закрыть, открыть снова, токен всё ещё действует).
3. **Фронтенд-сервисы, сначала тесты.** `http.test.ts` (перенести тесты таймаута из `supabaseClient.test.ts`), `authService.test.ts` (переписать: восстановление из хранилища, вход, регистрация, выход без сети, просрочка, 401 при фоновой проверке → `signed-out`, сброс и смена пароля, параметры восстановления в адресе), `cloudConfigService.test.ts` (переписать), `recoveryLink.test.ts`, `serviceWorkerScript.test.ts` (+ тест: `/api/...` своего origin не перехватывается и не кэшируется). Затем реализация по пункту 6 и правка `createAuthApp.test.ts` под новый текст `resetSent`.
4. **Сборка и запуск.** `src/main.ts`, `vite.config.ts`, `public/sw.js`, `src/vite-env.d.ts`; удалить файлы Supabase.
5. **Документация.** `AGENTS.md`: разделы 1 (что это — аккаунт и синхронизация через локальный сервер), 2 (структура: `server/`, `data/`, `tsconfig.server.json`), 3 (команды: `serve` теперь Express; для `npm run dev` сначала `npm run serve` во втором терминале), 4 (сборка: внешних запросов нет), 5 (стек: Express 5, `node:sqlite`, Node ≥ 24; правила для `server/`), 6 (пункты про аккаунт и синхронизацию), 8, 9 (GitHub — только git), 10 (проверка в браузере: адреса `/api/...`); раздел 12 «Supabase» удалить, описать локальный сервер и `data/outbox/`. `docs/README.md` — команды и упоминания. Проверка поиском: в репозитории не осталось `supabase`, `VITE_SUPABASE`, `GitHub Pages`, `othrgtwctiqpajoevqxn` (кроме ключа очистки в `main.ts`).
6. **Финальная проверка** — пункт 9, пересобрать `dist/` через `npm start`.

## 9. Проверка

Автоматически: `npm run check` (типы фронтенда и сервера → lint → все тесты → сборка) проходит целиком; проверки запускать по очереди, не параллельно.

Вручную после `npm start`:

1. `http://localhost:4173/` открывает приложение; в консоли сервера — адрес и каталог данных.
2. Регистрация → статус синхронизации «Сохранено»; изменение списка → повторная синхронизация. Перезапуск сервера и перезагрузка страницы → вход сохранён.
3. Вход с неверным паролем → «Неверный email или пароль». Выход → повторный вход.
4. «Забыли пароль?» → в консоли ссылка на `localhost:4173`; открыть → окно «Новый пароль» → сохранить → вход с новым паролем.
5. DevTools → Network: все запросы только на тот же origin (`/api/...`), запросов к `supabase.co` нет.
6. Через туннель: то же самое по адресу туннеля; ссылка восстановления в консоли ведёт на адрес туннеля.
7. Остановить сервер: приложение работает локально, вход показывает «Нет соединения с сервером».
8. `git status`: `data/` не отображается.

## 10. Риски

- **`node:sqlite` — release candidate.** Используется базовый API (`DatabaseSync`, `prepare`, `get/all/run`, `exec`), стабильный с 22.5. Требуется Node ≥ 24 (у пользователя 24.21).
- **Публичный туннель.** Защита: scrypt, лимит попыток, токены в базе только хэшами. `--host` отдаёт трафик в локальную сеть по HTTP — для доступа извне использовать туннель.
- **Токен в localStorage и токен в якоре ссылки** — тот же класс рисков, что был у Supabase (XSS, подсовывание ссылки). Нового не добавлено.
- **Туннель подменяет `Host`** → проверка `redirectTo` не пройдёт (400 на «Забыли пароль?»). Тогда принимать `X-Forwarded-Host` (уже в правиле) или ослабить проверку до совпадения с origin запроса.
- **Сессии облака не подходят**: в браузере останется старый ключ `sb-…-auth-token`, он удаляется один раз при запуске. Аккаунты создаются заново.
- **`dist/` в репозитории** теперь собирается без внешних зависимостей; коммитить его по-прежнему по желанию.

## 11. Вне рамок

Отправка настоящих писем (SMTP), перенос данных и аккаунтов из Supabase, HTTPS в локальной сети, панель администратора, резервное копирование базы (файл `data/home-flow.db` копируется вручную при остановленном сервере).

## 12. Указания исполнителю

- Новое правило начинается с теста (`domain/*.test.ts` для фронтенда, `server/*.test.ts` для сервера); проверки — по очереди.
- После правки `package.json` один раз выполнить `npm install`, до этого серверные тесты не запускать.
- Серверные файлы не импортируют `src/`; фронтенд ничего не знает о `node:sqlite`.
- Если `node --version` ниже 24 — остановиться и сообщить: сервер не запустится.
