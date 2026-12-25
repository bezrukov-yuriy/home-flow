import { copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';
import type { Plugin } from 'vite';

/**
 * Копирует собранный plan.html в index.html, чтобы приложение открывалось
 * и по корню сайта — на любом статичном сервере и хостинге.
 * Берёт каталог сборки из параметров Vite: работает и с нестандартным --outDir.
 */
function emitIndexCopy(): Plugin {
  return {
    name: 'home-flow:emit-index-copy',
    apply: 'build',
    writeBundle(options) {
      if (options.dir === undefined) {
        return;
      }
      const page = join(options.dir, 'plan.html');
      copyFileSync(page, join(options.dir, 'index.html'));
    },
  };
}

// Один файл конфигурации обслуживает и Vite, и Vitest.
// Точка входа — plan.html, как у исходной страницы; на выходе один
// самодостаточный файл dist/plan.html со встроенными скриптом и стилями
// и его копия dist/index.html для открытия по корню сайта.
// appType 'mpa': страница статическая, клиентской маршрутизации нет,
// поэтому неизвестные адреса должны давать 404, а не отдавать приложение.
// base './': адреса манифеста и иконок в собранной странице остаются относительными —
// приложение открывается и из корня сайта, и из подкаталога, и файлом.
// API приложение зовёт по относительному адресу /api — тот же origin, что у страницы:
// локальный сервер (server/index.ts) отдаёт и статику, и API на одном порту 4173.
export default defineConfig({
  appType: 'mpa',
  base: './',
  // Кроме localhost и IP-адресов Vite отвечает только на перечисленные имена
  // хостов (защита от DNS rebinding). Имя туннеля случайное
  // (например, https://amber-squid-0478.a.tuna.free), поэтому разрешён весь
  // домен tuna.free вместе с поддоменами — работает и `npm run dev`.
  // Запросы /api сервер разработки (npm run dev, порт 5173) передаёт локальному
  // серверу приложения (npm run serve, порт 4173) — его запускают во втором терминале.
  server: {
    allowedHosts: ['.tuna.free'],
    proxy: { '/api': 'http://127.0.0.1:4173' },
  },
  plugins: [viteSingleFile(), emitIndexCopy()],
  build: {
    rollupOptions: {
      input: fileURLToPath(new URL('./plan.html', import.meta.url)),
    },
  },
  test: {
    environment: 'happy-dom',
    // Тесты сервера (server/*.test.ts) помечены окружением node внутри файла.
    include: ['src/**/*.test.ts', 'server/**/*.test.ts'],
  },
});
