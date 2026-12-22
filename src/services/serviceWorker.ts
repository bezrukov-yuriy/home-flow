/** Регистрация service worker — кэширование оболочки приложения для работы без сети. */
export interface ServiceWorkerRegistrar {
  /**
   * Регистрирует скрипт и разрешается в true. false — браузер не поддерживает service worker
   * или регистрация не удалась (например, страница открыта файлом): приложение работает и без него.
   */
  register(): Promise<boolean>;
}

/**
 * Регистрирует service worker браузера. Адрес скрипта задаётся относительно страницы;
 * область действия — каталог скрипта, поэтому приложение работает из любого подкаталога.
 */
export function createBrowserServiceWorkerRegistrar(scriptUrl: string): ServiceWorkerRegistrar {
  return {
    async register() {
      if (!('serviceWorker' in navigator)) {
        return false;
      }
      try {
        await navigator.serviceWorker.register(scriptUrl);
        return true;
      } catch {
        return false;
      }
    },
  };
}
