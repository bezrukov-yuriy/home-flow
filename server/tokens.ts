/**
 * Токены сессий и восстановления: 32 случайных байта в base64url.
 * В базе хранится только их sha256-хэш: даже копия файла базы не даёт готовых токенов.
 */
import { createHash, randomBytes } from 'node:crypto';

const TOKEN_BYTES = 32;

/** Новый случайный токен — тот, что уходит в браузер или в ссылку. */
export function newToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

/** Хэш токена — то, что пишется в базу и чем токен ищется. */
export function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
