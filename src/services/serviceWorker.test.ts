import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ServiceWorkerRegistrar } from './serviceWorker';
import { createBrowserServiceWorkerRegistrar } from './serviceWorker';

describe('createBrowserServiceWorkerRegistrar', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'serviceWorker');
  });

  it('resolves false when the browser has no service worker', async () => {
    const registrar: ServiceWorkerRegistrar = createBrowserServiceWorkerRegistrar('sw.js');
    await expect(registrar.register()).resolves.toBe(false);
  });

  it('registers the script by the given address and resolves true', async () => {
    const register = vi.fn<(scriptUrl: string) => Promise<object>>();
    Object.defineProperty(navigator, 'serviceWorker', { value: { register }, configurable: true });

    await expect(createBrowserServiceWorkerRegistrar('sw.js').register()).resolves.toBe(true);

    expect(register).toHaveBeenCalledWith('sw.js');
  });

  it('resolves false when registration fails', async () => {
    const register = vi.fn<() => Promise<object>>().mockRejectedValue(new Error('not allowed'));
    Object.defineProperty(navigator, 'serviceWorker', { value: { register }, configurable: true });

    await expect(createBrowserServiceWorkerRegistrar('sw.js').register()).resolves.toBe(false);
  });
});
