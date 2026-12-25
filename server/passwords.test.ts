// @vitest-environment node
import { scryptSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MIN_PASSWORD_LENGTH, hashPassword, verifyPassword } from './passwords.ts';

/** Формат строки в базе: scrypt$N$r$p$соль (16 байт base64url)$хэш (64 байта base64url). */
const HASH_PATTERN = /^scrypt\$16384\$8\$1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{86}$/;

describe('MIN_PASSWORD_LENGTH', () => {
  it('is the same rule as in the application (domain/auth.ts)', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(6);
  });
});

describe('hashPassword', () => {
  it('the hash is a scrypt string with the parameters and a random salt', async () => {
    const hash = await hashPassword('secret-1');

    expect(hash).toMatch(HASH_PATTERN);
    // Соль случайная: одинаковые пароли дают разные строки.
    expect(await hashPassword('secret-1')).not.toBe(hash);
    expect(hash).not.toContain('secret-1');
  });
});

describe('verifyPassword', () => {
  it('accepts the right password and rejects a wrong one', async () => {
    const hash = await hashPassword('secret-1');

    expect(await verifyPassword('secret-1', hash)).toBe(true);
    expect(await verifyPassword('secret-2', hash)).toBe(false);
    expect(await verifyPassword('secret-1 ', hash)).toBe(false);
    expect(await verifyPassword('', hash)).toBe(false);
  });

  it('takes the parameters from the stored string, not from the current settings', async () => {
    // Строка с другим N: если проверка считала бы ключ с текущим N, ключи не совпали бы.
    const salt = Buffer.alloc(16, 1);
    const key = scryptSync('secret-1', salt, 64, { N: 1024, r: 8, p: 1 });
    const stored = `scrypt$1024$8$1$${salt.toString('base64url')}$${key.toString('base64url')}`;

    expect(await verifyPassword('secret-1', stored)).toBe(true);
    expect(await verifyPassword('secret-2', stored)).toBe(false);
  });

  it('a damaged or foreign string is rejected without throwing', async () => {
    const hash = await hashPassword('secret-1');
    const parts = hash.split('$');
    const damaged = [parts[0], 'not-a-number', ...parts.slice(2)].join('$');

    expect(await verifyPassword('secret-1', '')).toBe(false);
    expect(await verifyPassword('secret-1', 'plaintext')).toBe(false);
    expect(await verifyPassword('secret-1', 'bcrypt$16384$8$1$a$b')).toBe(false);
    expect(await verifyPassword('secret-1', damaged)).toBe(false);
    expect(await verifyPassword('secret-1', `${hash}$extra`)).toBe(false);
    expect(await verifyPassword('secret-1', 'scrypt$0$8$1$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB')).toBe(false);
  });
});
