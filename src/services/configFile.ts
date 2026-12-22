/** Обмен файлом конфигурации с устройством пользователя. */
export interface ConfigFile {
  /** Отдаёт текст на скачивание под заданным именем файла. */
  download(name: string, text: string): void;
  /**
   * Открывает выбор файла и возвращает текст выбранного файла; null — если файл не выбран.
   * Промис отклоняется, если файл не удалось прочитать.
   */
  pickText(): Promise<string | null>;
}

/** Через сколько после скачивания освобождается временный адрес файла. */
const REVOKE_DELAY_MS = 1_000;

/** Допустимые типы файла в диалоге выбора: JSON-конфигурация. */
const ACCEPTED_TYPES = '.json,application/json';

/**
 * Создаёт обмен файлом средствами браузера: скачивание — ссылкой на объект в памяти,
 * выбор файла — скрытым полем input[type=file], которое удаляется после выбора.
 */
export function createBrowserConfigFile(getDocument: () => Document = () => document): ConfigFile {
  return {
    download(name, text) {
      const doc = getDocument();
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const anchor = doc.createElement('a');
      anchor.href = url;
      anchor.download = name;
      anchor.hidden = true;
      doc.body.append(anchor);
      anchor.click();
      anchor.remove();
      globalThis.setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
    },
    async pickText() {
      const doc = getDocument();
      const input = doc.createElement('input');
      input.type = 'file';
      input.accept = ACCEPTED_TYPES;
      input.hidden = true;
      doc.body.append(input);
      try {
        return await new Promise<string | null>((resolve, reject) => {
          input.addEventListener('change', () => {
            const file = input.files?.[0];
            if (file === undefined) {
              resolve(null);
              return;
            }
            file.text().then(resolve, reject);
          });
          input.addEventListener('cancel', () => resolve(null));
          input.click();
        });
      }
      finally {
        input.remove();
      }
    },
  };
}
