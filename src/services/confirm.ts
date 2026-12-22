/** Диалог подтверждения: вопрос пользователю с ответом «да» или «нет». */
export interface ConfirmDialog {
  /** Возвращает true, если пользователь подтвердил действие. */
  confirm(message: string): boolean;
}

/** То, что нужно от окна браузера для системного подтверждения. */
interface ConfirmHost {
  confirm(message: string): boolean;
}

/** Создаёт диалог подтверждения из системного окна confirm браузера. */
export function createSystemConfirm(getHost: () => ConfirmHost = () => window): ConfirmDialog {
  return {
    confirm(message: string): boolean {
      return getHost().confirm(message);
    },
  };
}
