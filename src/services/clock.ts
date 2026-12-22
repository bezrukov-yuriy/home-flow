/** Источник текущего времени. */
export interface Clock {
  now(): Date;
}

/** Часы устройства. */
export const systemClock: Clock = { now: () => new Date() };
