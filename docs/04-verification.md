# Проверка поведения

В документе описано, как проверялась работа «Режима дня» и что именно подтвердилось. Проверка двухуровневая: логика — прогоном скрипта страницы с фиксированным временем, поведение целиком — в настоящем Chrome.

## 1. Уровень 1. Логика с фиксированным временем

### Методика

- Скрипт извлекается из `plan.html` не вручную, а во время запуска, и исполняется в песочнице Node (`vm`) с заглушками `document`, `localStorage` и `setInterval`.
- Часы фиксированные: `Date` подменён классом, который отдаёт заданное время для вызовов без аргументов; часовой пояс — UTC.
- Для каждого набора текст записывается в поле, вызывается обработчик `input`, фиксируются карточки и содержимое хранилища.
- Каждый набор выполняется в новом окружении, если не указано иное.

Так проверяется логика, а не оформление: заглушки заменяют собой DOM.

### Результаты

#### Порядок и выделение

| Проверка | Время | Ввод | Результат |
| --- | --- | --- | --- |
| T1 | 12:00 | `🌅 09:00 встать`, `🚽 09:15 горшок`, `🍎 10:00 завтрак`, `🍽 13:00 обед`, `🌙 21:00 отбой` | `13:00 обед` — выделено, «через 1ч 0мин»; далее `21:00`, `09:00`, `09:15`, `10:00` без выделения |
| T10 | 12:00 | `🍽 13:00 обед`, `☕ 13:00 кофе` | выделено первое по порядку ввода, второе — обычное |
| T14 | 23:30 | `🌙 23:45 последние дела`, `🌅 00:15 ночью` | `23:45` выделено, «через 15 мин»; `00:15` показано следующей датой |

#### Какие строки разбираются

Время — 12:00, кроме T2.

| Проверка | Ввод | Результат |
| --- | --- | --- |
| T2 | `🌅 9:05 подъём` при времени 08:00 | карточка `9:05`, выделена, «через 1ч 5мин» |
| T3 | `🌅 10:00 a`, `   🌅 11:00 b`, `🌙 12:30 c` | 2 карточки: `12:30 c` выделена, «через 30 мин»; затем `10:00 a`. Строка с отступом отброшена |
| — | `   🌅 13:00 a`, `🌙 21:00 b` | 2 карточки: отступ в первой строке обрезан. Табуляция или пробелы в начале второй строки отбрасывают её |
| T4 | `🌅 10:00 a   ` | карточка есть, концевые пробелы сохранены в названии |
| T5 | `🌅` + табуляция + `10:00` + табуляция + `завтрак`; `🌅   10:00   x` | обе строки приняты |
| T6 | две строки событий, между ними пустая строка и строка из пробелов | 2 карточки |
| T7 | `завтрак`; `🌅 10:00`; `10:00 завтрак`; `09:00` | по 0 карточек |
| T8 | `Утро 10:00 подъём` | карточка есть, на месте эмодзи — слово `Утро` |
| T9 | `🌅 12:5 x`; `🌅 123:00 x`; `🌅 10:00:00 x` | по 0 карточек |

#### Время вне диапазона

Время — 12:00. Регулярное выражение пропускает такие значения, а `Date` пересчитывает их с переполнением.

| Ввод | Вычисленная дата события | Надпись на карточке |
| --- | --- | --- |
| `🌅 25:00 x` | 16.12, 01:00 | «через 13ч 0мин» |
| `🌅 09:60 x` | 16.12, 10:00 | «через 22ч 0мин» |
| `🌅 99:99 x` | 19.12, 04:39 | «через 88ч 39мин» |

#### Надпись об оставшемся времени

`formatRemaining` вызывался напрямую.

| Осталось | Результат |
| --- | --- |
| 0 мс | `через 0 мин` |
| 59 999 мс | `через 0 мин` |
| 60 000 мс | `через 1 мин` |
| 3 599 999 мс | `через 59 мин` |
| 3 600 000 мс | `через 1ч 0мин` |
| 3 660 000 мс | `через 1ч 1мин` |
| 5 400 000 мс | `через 1ч 30мин` |
| 86 400 000 мс | `через 24ч 0мин` |
| −1 мс | `сейчас` |
| −60 000 мс | `сейчас` |

#### Состояние `past`

| Проверка | Ввод | Результат |
| --- | --- | --- |
| T12 | `🍽 12:00 обед`, время события совпадает с текущим до миллисекунды | класс `past` |
| T12 | то же, текущее время на 1 мс больше | событие перенесено на завтра, класс `next`, «через 23ч 59мин» |

#### Разметка в названии

| Проверка | Ввод | Результат |
| --- | --- | --- |
| T13 | `🌅 13:00 <b>жирный</b> текст` | в карточку вставлено `<span class="event-label"><b>жирный</b> текст</span>` — разметка не экранирована |

#### Хранение и таймер

| Проверка | Результат |
| --- | --- |
| T15 | после ввода `localStorage['day-schedule']` равен тексту; в новом окружении с тем же хранилищем текст восстановлен в поле, 5 карточек |
| T16 | пустой ввод: 0 карточек, в хранилище сохранена пустая строка |
| T17 | зарегистрирован интервал 30 000 мс |

### Скрипт для самостоятельного запуска

Сценарий ниже не требует установки пакетов — нужен только Node.js. Он запускает настоящий скрипт страницы, поэтому годится и для проверки после изменений в `plan.html`.

Сохраните код в файл `check-plan.mjs` рядом с `plan.html` (код страницы — в [07-source-code.md](07-source-code.md)) и выполните:

```
TZ=UTC node check-plan.mjs plan.html
```

Для каждого набора сценарий печатает карточки в виде `классы | время | метка | название | отсчёт`.

```js
// check-plan.mjs — проверка логики страницы «Режим дня» без браузера.
// Запуск:  TZ=UTC node check-plan.mjs plan.html
import vm from "node:vm";
import fs from "node:fs";

const html = fs.readFileSync(process.argv[2], "utf8");
const code = html.match(/<script>([\s\S]*?)<\/script>/)[1]; // встроенный скрипт страницы

// Запускает скрипт страницы в песочнице: nowMs — «сейчас», stored — содержимое localStorage.
function boot(nowMs, stored = {}) {
  const store = { ...stored };
  const input = { value: "", handlers: {}, addEventListener(type, fn) { this.handlers[type] = fn; } };
  const events = { innerHTML: "", children: [], appendChild(el) { this.children.push(el); } };
  const elements = { input, events };
  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [nowMs])); }
    static now() { return nowMs; }
  }
  const ctx = {
    Date: FakeDate,
    document: {
      getElementById: (id) => elements[id] ?? null,
      createElement: () => ({ className: "", innerHTML: "" }),
    },
    localStorage: {
      getItem: (key) => (key in store ? store[key] : null),
      setItem: (key, value) => { store[key] = String(value); },
    },
    setInterval: () => 0,
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return { ctx, input, events, store };
}

// Имитирует ввод текста и возвращает карточки в виде строк.
function type(env, text) {
  env.input.value = text;
  env.input.handlers.input();
  const field = (html, cls) => html.match(new RegExp(`${cls}">(.*?)</span>`))?.[1] ?? "";
  return env.events.children.map((el) =>
    [el.className, field(el.innerHTML, "event-time"), field(el.innerHTML, "event-emoji"),
     field(el.innerHTML, "event-label"), field(el.innerHTML, "event-remaining")].join(" | "));
}

const at = (h, m = 0) => Date.UTC(2026, 11, 15, h, m); // 15 декабря 2026 года, UTC
const SCHEDULE = "🌅 09:00 встать\n🚽 09:15 горшок\n🍎 10:00 завтрак\n🍽 13:00 обед\n🌙 21:00 отбой";

const cases = [
  ["Порядок и выделение (сейчас 12:00)", at(12), SCHEDULE],
  ["Строка с отступом в начале", at(12), "🌅 10:00 a\n   🌅 11:00 b\n🌙 12:30 c"],
  ["Нет метки", at(12), "10:00 завтрак"],
  ["Нет названия", at(12), "🌅 10:00"],
  ["Минуты одной цифрой", at(12), "🌅 12:5 x"],
  ["Время вне суток", at(12), "🌅 25:00 x"],
  ["Время события совпало с «сейчас» до миллисекунды", at(12), "🍽 12:00 обед"],
  ["Переход через полночь (сейчас 23:30)", at(23, 30), "🌙 23:45 последние дела\n🌅 00:15 ночью"],
  ["Пустой ввод", at(12), ""],
];

for (const [name, nowMs, text] of cases) {
  console.log(`\n# ${name}\n# ввод: ${JSON.stringify(text)}`);
  const cards = type(boot(nowMs), text);
  console.log(cards.length ? cards.join("\n") : "(карточек нет)");
}

console.log("\n# formatRemaining");
const env = boot(at(12));
for (const ms of [0, 59999, 60000, 3599999, 3600000, 3660000, 86400000, -1]) {
  env.ctx.ms = ms;
  console.log(`${ms} мс -> ${vm.runInContext("formatRemaining(ms)", env.ctx)}`);
}

console.log("\n# Хранение: повторное открытие страницы");
const first = boot(at(12));
type(first, SCHEDULE);
const second = boot(at(12), first.store);
console.log(`текст восстановлен: ${second.input.value === SCHEDULE}; карточек: ${second.events.children.length}`);
```

Ожидаемый результат — значения из таблиц выше; сценарий проверен на Node.js 24.

## 2. Уровень 2. Настоящий Chrome

### Методика

- Браузер — Chrome 159.0.8154.59 для Windows в headless-режиме, с отдельным временным профилем; часовой пояс Europe/Moscow; проверка проводилась 15.12.2026 с 16:22 до 16:31.
- Браузер управлялся по протоколу DevTools без дополнительных пакетов; текст вписывался в поле и сопровождался событием `input`, как при вводе с клавиатуры.
- Ширина окна — 1280 px, для проверки узкого экрана — 375 px.

### Результаты

| Проверка | Результат |
| --- | --- |
| Исходное состояние живой страницы | 0 карточек; на странице два скрипта — встроенный и служебный Netlify; виджета Requestly нет |
| Ввод расписания из пяти строк (в 16:22 и повторно в 16:27) | 5 карточек; порядок `21:00`, `09:00`, `09:15`, `10:00`, `13:00`; выделено `21:00 отбой` — «через 4ч 37мин» и «через 4ч 32мин» соответственно |
| Сохранение | текст записан в `localStorage` |
| Повторное открытие страницы | текст восстановлен, 5 карточек |
| Таймер | отметка, поставленная на карточку, исчезла за 32 с — список перестроился; отсчёт сменился с «через 4ч 32мин» на «через 4ч 31мин» |
| Стили | все вычисленные значения совпали с таблицей стилей: цвета, отступы, размеры шрифтов, скругления, `flex` |
| Разные адреса | на основном адресе расписание сохранено; на адресе деплоя хранилище пусто, поле пустое |
| Ширина 375 px | горизонтальной прокрутки нет; карточка 335 px; длинное название — 6 строк, высота карточки 146 px; отсчёт не переносится |
| Локальная копия `plan.html` | работает: карточки, сохранение и восстановление после повторного открытия |
| Файл «Режим дня.mhtml» | 0 скриптов; после ввода расписания 0 карточек; обращение к `localStorage` даёт `SecurityError`; виджет Requestly в разметке есть |

Скрипт проверки приведён в приложении в конце документа.

## 3. Ограничения проверки

- Проверен один браузер на одной операционной системе: Chrome 159 для Windows. Поведение в Firefox, Edge и Safari не проверялось.
- Режим headless: отрисовка та же, что в видимом окне, но поведение при свёрнутой или фоновой вкладке не проверялось.
- Узкий экран проверен эмуляцией ширины окна, а не на телефоне.
- Отсчёт времени проверен только в московском часовом поясе.
- Запрет хранения данных в браузере не воспроизводился: сценарий с исключением от `localStorage` следует из кода, но не запускался.

## 4. Выводы

- Поведение, описанное в [01-user-guide.md](01-user-guide.md) и [02-architecture.md](02-architecture.md), подтвердилось на обоих уровнях.
- Особенности из [05-limitations.md](05-limitations.md) — перенос прошедших событий на завтра, недостижимое состояние `past`, отсутствие проверки времени, молчаливый отброс строк, вставка без экранирования — воспроизводятся стабильно.
- Файл «Режим дня.mhtml» в браузере ведёт себя именно так, как описано в [06-mhtml-snapshot.md](06-mhtml-snapshot.md): список не строится.

## Приложение. Скрипт проверки в браузере

Сценарий управляет Chrome по протоколу DevTools средствами самого Node.js 22+ — без дополнительных пакетов. Нужен Chrome, запущенный с параметром `--remote-debugging-port=9333` и отдельным каталогом профиля `--user-data-dir`. Переменная окружения `MHTML_URL` необязательна: в ней передаётся адрес `file:///…` копии файла «Режим дня.mhtml».

```
node browser-check.mjs 9333 .
```

<details>
<summary>Код сценария</summary>

```js
// browser-check.mjs — проверка страницы «Режим дня» в настоящем Chrome по протоколу DevTools.
// Нужны только Node.js 22+ (встроенные fetch и WebSocket) и Chrome, запущенный
// с параметром --remote-debugging-port. Сторонние пакеты не используются.
// Запуск: node browser-check.mjs <порт> <каталог для скриншотов>
import fs from "node:fs";

const [port = "9333", outDir = "/tmp/kilo/verify"] = process.argv.slice(2);
const LIVE = "https://bespoke-phoenix-8e31ef.netlify.app/plan.html";
const MHTML = process.env.MHTML_URL; // необязательно: file:///… к копии «Режим дня.mhtml»
const SCHEDULE = "🌅 09:00 встать\n🚽 09:15 горшок\n🍎 10:00 завтрак\n🍽 13:00 обед\n🌙 21:00 отбой";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const withTimeout = (promise, ms, label) => Promise.race([
  promise,
  sleep(ms).then(() => { throw new Error(`таймаут: ${label}`); }),
]);
const out = (name, value) => console.log(`\n== ${name} ==\n${JSON.stringify(value, null, 2)}`);

const info = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
console.log("Browser:", info.Browser);
const ws = new WebSocket(info.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

let seq = 0;
const pending = new Map();
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  const p = pending.get(msg.id);
  if (!p) return;
  pending.delete(msg.id);
  if (msg.error) p.reject(new Error(JSON.stringify(msg.error))); else p.resolve(msg.result);
};
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params, sessionId }));
});

// Закрываем вкладки, оставшиеся от предыдущих запусков.
for (const t of await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) {
  if (t.type === "page") await withTimeout(send("Target.closeTarget", { targetId: t.id }), 3000, "closeTarget").catch(() => {});
}

const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
const cmd = (method, params) => send(method, params, sessionId);
const evaluate = async (expression) => {
  const r = await withTimeout(cmd("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }), 10000, "Runtime.evaluate");
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || JSON.stringify(r.exceptionDetails));
  return r.result.value;
};
// Достаточно готового DOM: скрипт приложения исполняется при разборе страницы, не дожидаясь load.
const waitReady = async () => {
  for (let i = 0; i < 12; i++) {
    const ok = await evaluate(`document.readyState !== "loading" && !!document.getElementById("input")`).catch(() => false);
    if (ok) return;
    await sleep(500);
  }
  throw new Error("page not ready");
};
const open = async (url) => {
  await withTimeout(cmd("Page.navigate", { url }), 5000, "Page.navigate").catch(() => {});
  await waitReady();
  await sleep(800);
};
const shot = async (name) => {
  const { data } = await withTimeout(cmd("Page.captureScreenshot", { format: "png" }), 20000, "captureScreenshot");
  fs.writeFileSync(`${outDir}/${name}`, Buffer.from(data, "base64"));
};
const CARDS = `[...document.querySelectorAll("#events .event")].map((e) => ({ cls: e.className, time: e.querySelector(".event-time")?.textContent, emoji: e.querySelector(".event-emoji")?.textContent, label: e.querySelector(".event-label")?.textContent, remaining: e.querySelector(".event-remaining")?.textContent }))`;
const style = (selector, props) => `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const s = getComputedStyle(el); return Object.fromEntries(${JSON.stringify(props)}.map((p) => [p, s.getPropertyValue(p)])); })()`;
const typeSchedule = `(() => { const t = document.getElementById("input"); t.value = ${JSON.stringify(SCHEDULE)}; t.dispatchEvent(new Event("input", { bubbles: true })); return { now: new Date().toString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, stored: localStorage.getItem("day-schedule"), cards: ${CARDS} }; })()`;
const nextCard = `${CARDS}.find((c) => c.cls.includes("next")) ?? null`;

await cmd("Page.enable");
await cmd("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

// --- Живая страница ---
await open(LIVE);
out("Живая страница: до ввода", await evaluate(`({ url: location.href, title: document.title, viewport: [innerWidth, innerHeight], readyState: document.readyState, scripts: [...document.scripts].map((s) => s.src || "(встроенный)"), requestlyWidget: !!document.querySelector("rq-implicit-test-rule-widget"), cards: ${CARDS}.length, resources: performance.getEntriesByType("resource").map((r) => ({ url: r.name.slice(0, 70), ms: Math.round(r.duration), initiator: r.initiatorType })) })`));
out("Живая страница: после ввода расписания", await evaluate(typeSchedule));
out("Живая страница: вычисленные стили", await evaluate(`({
  body: ${style("body", ["background-color", "color", "padding", "font-family"])},
  h1: ${style("h1", ["text-align", "font-size", "font-weight", "color", "margin-bottom"])},
  textarea: ${style("textarea", ["background-color", "border-color", "border-radius", "font-family", "font-size", "height", "width"])},
  event: ${style(".event:not(.next)", ["background-color", "border-radius", "padding", "margin", "color", "font-size"])},
  next: ${style(".event.next", ["color", "background-color", "font-weight"])},
  time: ${style(".event-time", ["color", "min-width"])},
  emoji: ${style(".event-emoji", ["font-size"])},
  label: ${style(".event-label", ["flex-grow", "flex-shrink", "flex-basis"])},
  remaining: ${style(".event-remaining", ["color", "font-size", "white-space"])},
  pastCards: document.querySelectorAll(".event.past").length,
})`));
await shot("plan-live.png").catch((e) => console.log("Скриншот пропущен:", e.message));

await withTimeout(cmd("Page.navigate", { url: "about:blank" }), 5000, "Page.navigate").catch(() => {});
await sleep(1000);
await open(LIVE); // повторное открытие страницы = перезагрузка
out("Живая страница: после перезагрузки", await evaluate(`({ restored: document.getElementById("input").value === ${JSON.stringify(SCHEDULE)}, cards: ${CARDS}.length })`));

// Отметка на карточке исчезнет, только если список перестроится по таймеру.
await evaluate(`document.querySelector("#events .event").dataset.marker = "before-timer"`);
const nextBefore = await evaluate(nextCard);
await sleep(32000);
out("Живая страница: таймер 30 секунд", await evaluate(`({ markerSurvived: document.querySelector("#events .event")?.dataset.marker === "before-timer", cards: ${CARDS}.length, next: ${nextCard} })`));
console.log("ближайшая карточка до ожидания:", JSON.stringify(nextBefore));

await evaluate(`localStorage.removeItem("day-schedule")`);

// --- Снимок MHTML ---
if (MHTML) {
  await open(MHTML);
  out("Снимок MHTML: до ввода", await evaluate(`({ url: location.href, title: document.title, readyState: document.readyState, scripts: document.scripts.length, stylesheetLinks: [...document.querySelectorAll("link[rel=stylesheet]")].map((l) => l.getAttribute("href")), requestlyWidget: !!document.querySelector("rq-implicit-test-rule-widget"), hasInput: !!document.getElementById("input"), placeholder: document.getElementById("input")?.placeholder, cards: ${CARDS}.length })`));
  out("Снимок MHTML: после ввода расписания", await evaluate(`(() => { const t = document.getElementById("input"); t.value = ${JSON.stringify(SCHEDULE)}; t.dispatchEvent(new Event("input", { bubbles: true })); let stored; try { stored = localStorage.getItem("day-schedule"); } catch (e) { stored = "ошибка доступа: " + e.name; } return { cards: ${CARDS}.length, stored, eventsHtml: document.getElementById("events").innerHTML }; })()`));
  await shot("plan-mhtml.png");
}

await Promise.race([send("Browser.close"), sleep(3000)]);
ws.close();

```

</details>
