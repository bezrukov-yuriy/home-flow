/**
 * Пароли: медленный хэш scrypt (встроенный модуль crypto) со случайной солью.
 *
 * В базе пароль хранится строкой `scrypt$<N>$<r>$<p>$<соль>$<хэш>` (соль и хэш — base64url).
 * Параметры записаны в самой строке, и проверка идёт по ним, а не по текущим настройкам, —
 * параметры можно менять, не сбрасывая чужие пароли. Хэш считается асинхронно: пока scrypt
 * работает (десятки миллисекунд), цикл событий не заблокирован и остальные запросы обслуживаются.
 */
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/** Минимальная длина пароля — то же правило, что и в приложении (domain/auth.ts). */
export const MIN_PASSWORD_LENGTH = 6;

/** Параметры scrypt: N = 16384, r = 8, p = 1 — одна проверка занимает десятки миллисекунд. */
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SALT_BYTES = 16;
const KEY_BYTES = 64;

/** Пределы параметров из строки в базе: строка с чужим N не заставит сервер считать чрезмерно долгий хэш. */
const MAX_N = 1 << 20;
const MAX_R = 32;
const MAX_P = 16;

/** Имя алгоритма в начале строки хэша. */
const ALGORITHM = 'scrypt';

/** Ключ scrypt для пароля и соли — обещание, а не синхронный вызов. */
function deriveKey(
  password: string,
  salt: Buffer,
  n: number,
  r: number,
  p: number,
  keyLength: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, { N: n, r, p }, (error, key) => {
      if (error !== null) {
        reject(error);
        return;
      }
      resolve(key);
    });
  });
}

function isPositiveInteger(value: number, max: number): boolean {
  return Number.isSafeInteger(value) && value > 0 && value <= max;
}

/** Строго читает base64url: строка с посторонними символами — не байты соли или хэша. */
function decodeBase64Url(value: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) {
    return null;
  }
  const bytes = Buffer.from(value, 'base64url');
  return bytes.toString('base64url') === value ? bytes : null;
}

/** Хэширует пароль: строка для столбца password_hash. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await deriveKey(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P, KEY_BYTES);
  return [ALGORITHM, SCRYPT_N, SCRYPT_R, SCRYPT_P, salt.toString('base64url'), key.toString('base64url')].join('$');
}

/**
 * Проверяет пароль против строки из базы. Сравнение не зависит от времени (timingSafeEqual).
 * Повреждённая или чужая строка — false, без исключения: войти по ней нельзя в любом случае.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== ALGORITHM) {
    return false;
  }
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!isPositiveInteger(n, MAX_N) || !isPositiveInteger(r, MAX_R) || !isPositiveInteger(p, MAX_P)) {
    return false;
  }
  const salt = decodeBase64Url(parts[4] ?? '');
  const expected = decodeBase64Url(parts[5] ?? '');
  if (salt === null || expected === null || expected.length === 0) {
    return false;
  }
  let key: Buffer;
  try {
    key = await deriveKey(password, salt, n, r, p, expected.length);
  } catch {
    // Недопустимая комбинация параметров в строке: пароль не подходит.
    return false;
  }
  return key.length === expected.length && timingSafeEqual(key, expected);
}
