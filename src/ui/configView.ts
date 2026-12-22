/** Вид сообщения о работе с конфигурацией: info — успех, warning — ошибка. */
export type ConfigNoticeKind = 'info' | 'warning';

/** Сообщение о результате сохранения или загрузки конфигурации. */
export interface ConfigNotice {
  readonly kind: ConfigNoticeKind;
  readonly text: string;
}

/** Элементы DOM для сообщений о работе с конфигурацией. */
export interface ConfigViewElements {
  /** Блок сообщения над вкладками; в разметке имеет role="status". */
  notice: HTMLElement;
}

/** Представление сообщений о работе с конфигурацией. */
export interface ConfigView {
  /** Показывает сообщение; null прячет блок. */
  setNotice(notice: ConfigNotice | null): void;
}

/** Создаёт представление сообщений о конфигурации из элементов DOM. */
export function createConfigView(elements: ConfigViewElements): ConfigView {
  const { notice } = elements;
  return {
    setNotice(message) {
      if (message === null) {
        notice.hidden = true;
        notice.textContent = '';
        return;
      }
      notice.textContent = message.text;
      notice.className = `notice notice-${message.kind}`;
      notice.hidden = false;
    },
  };
}
