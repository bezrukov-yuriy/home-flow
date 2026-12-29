import type { SyncConflictInfo } from '../domain/cloudSync';
import type { AuthUser, SyncStatus } from '../domain/types';

/** Выбор пользователя при расхождении данных браузера и облака. */
export type SyncChoice =
  /** Взять данные из облака, заменив данные браузера. */
  | 'cloud'
  /** Сохранить данные браузера в облако, заменив облачные. */
  | 'local';

/**
 * Представление облачной синхронизации: аккаунт, статус синхронизации и вопрос о конфликте данных.
 * Представление только показывает и спрашивает; действия выполняет приложение (createCloudSyncApp).
 */
export interface CloudSyncView {
  /** Показывает вошедшего пользователя; null — никто не вошёл, индикатор скрыт. */
  setAccount(user: AuthUser | null): void;
  /** Показывает статус синхронизации (подпись — domain/cloudSync.ts, syncStatusLabel). */
  setStatus(status: SyncStatus): void;
  /** Показывает пояснение к ошибке; null прячет пояснение. */
  setError(message: string | null): void;
  /**
   * Спрашивает, что делать, когда данные браузера и облака различаются. info описывает обе стороны —
   * когда изменены, какая свежее и что отличается. Промис разрешается выбором пользователя или null,
   * если он закрыл вопрос, не выбрав.
   */
  askConflict(info: SyncConflictInfo): Promise<SyncChoice | null>;
}
