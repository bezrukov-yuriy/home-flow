/**
 * Сервис облачной конфигурации — граница между приложением и хранилищем JSON-конфига пользователя
 * (таблица public.user_configs в Supabase, доступ к ней ограничен Row Level Security).
 *
 * Конфигурация та же, что в файле home-flow-ГГГГ-ММ-ДД.json (domain/config.ts). Приложение работает
 * только с интерфейсом CloudConfigService: реализация на @supabase/supabase-js подключается в main.ts,
 * в тестах её подменяют фейком. Неудача возвращается результатом, а не исключением.
 */
import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import type { AppConfig } from '../domain/config';
import type { ServiceError, ServiceFailure, ServiceSuccess } from '../domain/types';

/** Успешно прочитанная облачная конфигурация. */
export interface CloudConfigSuccess extends ServiceSuccess {
  /**
   * Конфигурация в том виде, в каком её вернул сервис, или null — записи у пользователя ещё нет.
   * Данные приходят извне: перед применением их проверяет readConfigValues (domain/config.ts).
   */
  readonly config: unknown;
  /** Момент последнего сохранения в облаке (ISO-строка) или null. */
  readonly updatedAt: string | null;
}

/** Результат чтения облачной конфигурации. */
export type CloudConfigResult = CloudConfigSuccess | ServiceFailure;

/** Сервис облачной конфигурации: одна запись у каждого пользователя. */
export interface CloudConfigService {
  /** Читает конфигурацию пользователя. */
  fetchUserConfig(userId: string): Promise<CloudConfigResult>;
  /** Сохраняет конфигурацию пользователя, заменяя прежнюю. */
  saveUserConfig(userId: string, config: AppConfig): Promise<ServiceSuccess | ServiceFailure>;
}

/** Имя таблицы с конфигурациями пользователей. */
const TABLE = 'user_configs';

/**
 * Переводит ошибку запроса к таблице в ServiceError. Статус 0 — запрос не дошёл до сервера:
 * нет сети. Код ошибки PostgREST сохраняется для диагностики.
 */
function toServiceError(error: PostgrestError, status: number): ServiceError {
  return { code: error.code === '' ? null : error.code, message: error.message, network: status === 0 };
}

/** Создаёт сервис облачной конфигурации на клиенте Supabase (services/supabaseClient.ts). */
export function createSupabaseCloudConfigService(client: SupabaseClient): CloudConfigService {
  return {
    async fetchUserConfig(userId) {
      const { data, error, status } = await client
        .from(TABLE)
        .select('config, updated_at')
        .eq('user_id', userId)
        .maybeSingle();
      if (error !== null) {
        return { ok: false, error: toServiceError(error, status) };
      }
      return {
        ok: true,
        config: data === null ? null : data.config,
        updatedAt: data !== null && typeof data.updated_at === 'string' ? data.updated_at : null,
      };
    },

    async saveUserConfig(userId, config) {
      const { error, status } = await client.from(TABLE).upsert({ user_id: userId, config }, { onConflict: 'user_id' });
      return error === null ? { ok: true } : { ok: false, error: toServiceError(error, status) };
    },
  };
}
