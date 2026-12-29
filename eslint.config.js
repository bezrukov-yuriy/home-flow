// @ts-check

import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/', 'data/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Service worker — классический скрипт с глобалами окружения worker'а.
    files: ['public/**/*.js'],
    languageOptions: {
      globals: {
        self: 'readonly',
        caches: 'readonly',
        fetch: 'readonly',
        Request: 'readonly',
        Response: 'readonly',
        URL: 'readonly',
      },
    },
  },
  {
    // Служебные скрипты Node.
    files: ['scripts/**/*.mjs'],
    languageOptions: { globals: { console: 'readonly', Buffer: 'readonly', process: 'readonly', setTimeout: 'readonly' } },
  },
  {
    // Локальный сервер: Node-приложение, запускается напрямую без сборки.
    files: ['server/**/*.ts'],
    languageOptions: { globals: { process: 'readonly', console: 'readonly' } },
  },
);
