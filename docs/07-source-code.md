# Приложение. Исходный код `plan.html`

Код получен 15 декабря 2026 года с живой страницы по адресу, записанному в снимке: `https://6b04264b3fe37f5e846a4a65--bespoke-phoenix-8e31ef.netlify.app/plan.html`.

Приведён полностью, кроме одного элемента: после закрывающего `</html>` хостинг Netlify добавляет служебный тег `<script async src="/.netlify/scripts/hud?...">`, который к приложению не относится. Чтобы получить рабочую копию приложения, достаточно сохранить листинг в файл `plan.html`.

Нумерация строк здесь совпадает с нумерацией исходной страницы и используется в [02-architecture.md](02-architecture.md).

```html
<!doctype html>
<html lang="ru">
  <head>
    <meta charset="UTF-8" />
<!-- This site is hosted on Netlify. Anyone can build and deploy a site
     like this one for free: https://netlify.new/?utm_campaign=loops&utm_source=ai-legible&utm_medium=owned&utm_content=comment&utm_id=dda96b5d-8464-47da-bad4-07377117fd81
     Netlify hosting facts for this site: static/SSR served via Netlify Edge. -->
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Режим дня</title>
    <style>
      * {
        margin: 0;
        padding: 0;
        box-sizing: border-box;
      }
      body {
        font-family: system-ui, sans-serif;
        background: #1a1a2e;
        color: #e0e0e0;
        padding: 20px;
      }
      h1 {
        text-align: center;
        margin-bottom: 20px;
        color: #fff;
      }
      textarea {
        width: 100%;
        height: 300px;
        background: #16213e;
        color: #e0e0e0;
        border: 1px solid #0f3460;
        border-radius: 8px;
        padding: 12px;
        font-family: monospace;
        font-size: 14px;
        resize: vertical;
      }
      textarea:focus {
        outline: none;
        border-color: #53d8fb;
      }
      .events {
        margin-top: 24px;
      }
      .event {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 16px;
        margin: 6px 0;
        border-radius: 8px;
        background: #16213e;
        transition: all 0.3s;
      }
      .event.next {
        font-weight: 700;
        color: #4caf50;
        background: #1a2e1a;
      }
      .event.past {
        opacity: 0.4;
      }
      .event-left {
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 16px;
      }
      .event-time {
        color: #aaa;
        min-width: 50px;
      }
      .event-emoji {
        font-size: 20px;
      }
      .event-label {
        flex: 1;
      }
      .event-remaining {
        color: #53d8fb;
        font-size: 14px;
        white-space: nowrap;
      }
    </style>
  </head>
  <body>
    <h1>Режим дня</h1>

    <textarea
      id="input"
      placeholder="🌅 09:00 встать&#10;🚽 09:15 горшок"
    ></textarea>

    <div class="events" id="events"></div>

    <script>
      const STORAGE_KEY = "day-schedule";

      function parseSchedule(text) {
        return text
          .trim()
          .split("\n")
          .map((line) => {
            const m = line.match(/^(\S+)\s+(\d{1,2}:\d{2})\s+(.+)$/);
            if (!m) return null;
            const [_, emoji, time, label] = m;
            const [h, min] = time.split(":").map(Number);
            const now = new Date();
            const date = new Date(
              now.getFullYear(),
              now.getMonth(),
              now.getDate(),
              h,
              min,
            );
            if (date < now) date.setDate(date.getDate() + 1);
            return { emoji, time, label, date };
          })
          .filter(Boolean)
          .sort((a, b) => a.date - b.date);
      }

      function formatRemaining(ms) {
        const total = Math.floor(ms / 60000);
        if (total < 0) return "сейчас";
        const h = Math.floor(total / 60);
        const m = total % 60;
        if (h === 0) return `через ${m} мин`;
        return `через ${h}ч ${m}мин`;
      }

      function render() {
        const text = document.getElementById("input").value;
        const events = parseSchedule(text);
        const container = document.getElementById("events");
        container.innerHTML = "";

        const now = new Date();
        let nextFound = false;

        events.forEach((ev) => {
          const diff = ev.date - now;
          const isNext = !nextFound && diff > 0;
          const isPast = !isNext && diff <= 0;
          if (isNext) nextFound = true;

          const div = document.createElement("div");
          div.className =
            "event" + (isNext ? " next" : "") + (isPast ? " past" : "");

          div.innerHTML = `
      <div class="event-left">
        <span class="event-time">${ev.time}</span>
        <span class="event-emoji">${ev.emoji}</span>
        <span class="event-label">${ev.label}</span>
      </div>
      <span class="event-remaining">${isNext ? formatRemaining(diff) : ""}</span>
    `;
          container.appendChild(div);
        });
      }

      const input = document.getElementById("input");
      input.value = localStorage.getItem(STORAGE_KEY) || "";
      render();

      input.addEventListener("input", () => {
        localStorage.setItem(STORAGE_KEY, input.value);
        render();
      });

      setInterval(render, 30000);
    </script>
  </body>
</html>
```
