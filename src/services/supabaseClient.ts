/**
 * Клиент Supabase: настройки проекта и создание клиента @supabase/supabase-js.
 *
 * Адрес проекта и публичный (anon) ключ не секретны: они входят в собранную страницу и доступны
 * каждому посетителю. Доступ к данным ограничивает Row Level Security в базе, а не ключ.
 */
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';

/** Адрес проекта home-flow: запасное значение для сборки без переменных окружения. */
const PROJECT_URL = 'https://othrgtwctiqpajoevqxn.supabase.co';

/** Публичный (anon) ключ проекта home-flow: запасное значение для сборки без переменных окружения. */
const PROJECT_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im90aHJndHdjdGlxcGFqb2V2cXhuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc5Mzc2MDksImV4cCI6MjExMzUxMzYwOX0.CFOgMLwH8p6sUgSFM9wzUUJjQcvxFKAOj-v1B-PtpTA';

/** Настройки проекта, по которым создаётся клиент. */
export interface SupabaseSettings {
  /** Адрес проекта: https://<project-ref>.supabase.co. */
  readonly url: string;
  /** Публичный (anon) ключ: безопасен для фронтенда. */
  readonly anonKey: string;
}

/** Переменные сборки, из которых читаются настройки: import.meta.env или его аналог в тесте. */
export interface SupabaseEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
}

/**
 * Настройки проекта: переменные сборки VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY (файл .env,
 * образец — .env.example), а без них — запасные значения проекта. Поэтому сборка GitHub Actions
 * и локальный npm run build работают без настройки секретов.
 */
export function readSupabaseSettings(env: SupabaseEnv = import.meta.env): SupabaseSettings {
  return {
    url: env.VITE_SUPABASE_URL || PROJECT_URL,
    anonKey: env.VITE_SUPABASE_ANON_KEY || PROJECT_ANON_KEY,
  };
}

/** Параметры создания клиента. */
export interface SupabaseClientOptions {
  /** fetch можно подменить — например, в тестах. */
  readonly fetch?: typeof fetch;
  /**
   * Таймаут запроса в миллисекундах. Без него запрос ждёт ответа, сколько угодно долго.
   */
  readonly timeoutMs?: number;
}

/**
 * Время ожидания ответа сервера: запрос, не получивший ответ за это время, прерывается
 * и считается сетевой ошибкой. Три минуты: сам сервер отвечает быстро (около 0,5 секунды),
 * но на некоторых сетях путь от браузера до `*.supabase.co` зависает на десятки секунд
 * (HTTP/3 через QUIC сбоит, запрос виснет или обрывается) — за 20 секунд ответ не успевал
 * прийти, и вход обрывался. Соединение, которое замерло, само не отвечает — без ограничения
 * статус «Синхронизация…» держался бы до перезагрузки, поэтому предел всё же нужен.
 */
export const REQUEST_TIMEOUT_MS = 180_000;

/**
 * Оборачивает fetch таймаутом: ответ, не пришедший за timeoutMs, прерывает запрос, и клиент SDK
 * возвращает сетевую ошибку — ту же, что при отсутствии сети: приложение показывает
 * «Нет соединения с сервером» или «Нет сети» и предлагает повторить. Сигнал прерывания,
 * переданный в параметрах запроса, действует вместе с таймаутом.
 */
export function withRequestTimeout(baseFetch: typeof fetch, timeoutMs: number): typeof fetch {
  return async (input, init) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const outer = init?.signal;
    const onAbort = (): void => controller.abort();
    if (outer !== undefined && outer !== null) {
      if (outer.aborted) {
        controller.abort();
      } else {
        outer.addEventListener('abort', onAbort);
      }
    }
    try {
      return await baseFetch(input, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
      if (outer !== undefined && outer !== null) {
        outer.removeEventListener('abort', onAbort);
      }
    }
  };
}

/** fetch для клиента: заданный, при таймауте — обёрнутый; не задан вовсе — стандартный fetch браузера. */
function clientFetch(options: SupabaseClientOptions): typeof fetch | undefined {
  if (options.fetch === undefined && options.timeoutMs === undefined) {
    return undefined;
  }
  const base = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  return options.timeoutMs === undefined ? base : withRequestTimeout(base, options.timeoutMs);
}

/**
 * Создаёт клиент Supabase. Сессия сохраняется в localStorage и обновляется сама, поэтому вход
 * переживает перезагрузку страницы. Параметры адреса страницы после возврата из письма
 * (подтверждение email, сброс пароля) клиент разбирает сам — detectSessionInUrl.
 * fetch можно подменить — например, в тестах; timeoutMs ограничивает время ожидания ответа.
 */
export function createSupabaseClient(settings: SupabaseSettings, options: SupabaseClientOptions = {}): SupabaseClient {
  const fetchOption = clientFetch(options);
  return createClient(settings.url, settings.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
    global: fetchOption === undefined ? {} : { fetch: fetchOption },
  });
}
