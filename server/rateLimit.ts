/**
 * Ограничение попыток в памяти сервера: не больше max обращений по ключу за windowMs.
 * Ключ — «<адрес>|<email>»: брутфорс пароля одного аккаунта упирается в лимит, остальные
 * пользователи не затрагиваются. Состояние живёт до перезапуска сервера — этого достаточно:
 * лимит защищает от подбора, а не считает посетителей.
 */
export interface RateLimiterOptions {
  /** Сколько обращений разрешено по ключу за окно. */
  readonly max: number;
  /** Длина окна в миллисекундах. */
  readonly windowMs: number;
  /** Часы в миллисекундах с эпохи — для тестов; по умолчанию системные. */
  readonly now?: () => number;
}

export interface RateLimiter {
  /** Отмечает обращение по ключу; false — лимит исчерпан, обращение не засчитывается. */
  allow(key: string): boolean;
  /** Сколько миллисекунд осталось до освобождения ключа; 0 — ключ свободен. */
  retryAfterMs(key: string): number;
  /** Число ключей в памяти. */
  size(): number;
}

/** Когда ключей становится столько, все истёкшие удаляются — память не растёт без предела. */
const SWEEP_THRESHOLD = 1000;

export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const now = options.now ?? Date.now;
  const { max, windowMs } = options;
  /** Моменты обращений по ключу. */
  const attempts = new Map<string, number[]>();

  /** Моменты ключа, ещё действующие в момент time; удаляет опустевший ключ. */
  function live(key: string, time: number): number[] | undefined {
    const stamps = attempts.get(key);
    if (stamps === undefined) {
      return undefined;
    }
    const fresh = stamps.filter((stamp) => time - stamp < windowMs);
    if (fresh.length === 0) {
      attempts.delete(key);
      return undefined;
    }
    // Хранится тот же массив, что возвращается: обращение дописывается в него же.
    if (fresh.length === stamps.length) {
      return stamps;
    }
    attempts.set(key, fresh);
    return fresh;
  }

  /** Время до истечения самого раннего действующего обращения ключа. */
  function expiresAt(stamps: number[], time: number): number {
    const first = stamps[0];
    return first === undefined ? 0 : Math.max(0, first + windowMs - time);
  }

  return {
    allow(key) {
      const time = now();
      if (attempts.size >= SWEEP_THRESHOLD) {
        for (const known of [...attempts.keys()]) {
          live(known, time);
        }
      }
      const stamps = live(key, time);
      if (stamps !== undefined && stamps.length >= max) {
        return false;
      }
      if (stamps === undefined) {
        attempts.set(key, [time]);
      } else {
        stamps.push(time);
      }
      return true;
    },

    retryAfterMs(key) {
      const time = now();
      const stamps = live(key, time);
      return stamps === undefined || stamps.length < max ? 0 : expiresAt(stamps, time);
    },

    size() {
      return attempts.size;
    },
  };
}
