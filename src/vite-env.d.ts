/// <reference types="vite/client" />

// Переменные сборки Vite (файлы .env, переменные окружения CI). Без import: иначе дополнение типов не работает.

// Неизвестные ключи import.meta.env — ошибка типов: каждая переменная описана в ImportMetaEnv.
interface ViteTypeOptions {
  strictImportMetaEnv: unknown;
}

interface ImportMetaEnv {
  /** Адрес проекта Supabase: https://<project-ref>.supabase.co. */
  readonly VITE_SUPABASE_URL?: string;
  /** Публичный (anon) ключ проекта Supabase: безопасен для фронтенда, доступ ограничивает RLS. */
  readonly VITE_SUPABASE_ANON_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
