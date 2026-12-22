/** Параметр адреса страницы, в котором хранится id активной вкладки: `?tab=todo`. */
const TAB_QUERY_PARAM = 'tab';

/** Адрес страницы и заголовок, который показывает вкладка браузера. */
export interface PageLocation {
  /** id вкладки из адреса страницы; null, если параметр `tab` отсутствует или пуст. */
  readTab(): string | null;
  /**
   * Записывает id вкладки в адрес страницы, не добавляя запись в историю браузера;
   * остальные параметры и якорь сохраняются. Если браузер запретил менять адрес
   * (например, страница открыта файлом), ничего не происходит.
   */
  replaceTab(id: string): void;
  /** Ставит заголовок страницы. */
  setTitle(title: string): void;
}

/** То, что нужно от окна браузера для работы с адресом и заголовком. */
interface PageHost {
  readonly location: { readonly href: string };
  readonly history: {
    readonly state: unknown;
    replaceState(state: unknown, unused: string, url?: string | URL | null): void;
  };
  readonly document: { title: string };
}

/** Создаёт работу с адресом и заголовком страницы через окно браузера. */
export function createBrowserPageLocation(getHost: () => PageHost = () => window): PageLocation {
  return {
    readTab() {
      const value = new URL(getHost().location.href).searchParams.get(TAB_QUERY_PARAM);
      return value === '' ? null : value;
    },
    replaceTab(id) {
      const host = getHost();
      const url = new URL(host.location.href);
      url.searchParams.set(TAB_QUERY_PARAM, id);
      try {
        host.history.replaceState(host.history.state, '', url);
      }
      catch {
        // Браузер не разрешил менять адрес: вкладка уже переключилась, адрес остался прежним.
      }
    },
    setTitle(title) {
      getHost().document.title = title;
    },
  };
}
