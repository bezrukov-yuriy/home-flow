import { copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';
import type { Plugin } from 'vite';

/**
 * Копирует собранный plan.html в index.html, чтобы приложение открывалось
 * и по корню сайта — на любом статичном сервере и хостинге.
 */
function emitIndexCopy(): Plugin {
  const distDir = new URL('./dist/', import.meta.url);
  return {
    name: 'home-flow:emit-index-copy',
    apply: 'build',
    closeBundle() {
      copyFileSync(fileURLToPath(new URL('plan.html', distDir)), fileURLToPath(new URL('index.html', distDir)));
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
// приложение открывается и из корня сайта, и из подкаталога (GitHub Pages), и файлом.
export default defineConfig({
  appType: 'mpa',
  base: './',
  plugins: [viteSingleFile(), emitIndexCopy()],
  build: {
    rollupOptions: {
      input: fileURLToPath(new URL('./plan.html', import.meta.url)),
    },
  },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts'],
  },
});
