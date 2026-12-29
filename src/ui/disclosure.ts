/**
 * Элементы свёртываемого блока («спойлера»): кнопка-заголовок и тело, которое она показывает.
 */
export interface DisclosureElements {
  /**
   * Кнопка-заголовок: клик сворачивает или разворачивает тело. В разметке несёт
   * `aria-expanded` и `aria-controls` — стрелку разворачивает CSS по `aria-expanded`.
   */
  readonly toggle: HTMLButtonElement;
  /** Тело блока: скрыто (`hidden`), пока блок свёрнут. */
  readonly body: HTMLElement;
  /**
   * Элемент, ради которого блок открывают: клик по заголовку и `expand({ focus: true })`
   * переводят фокус на него. Без него раскрытие фокус не трогает.
   */
  readonly focusTarget?: HTMLElement;
}

/** Свёртываемый блок: кнопка-заголовок показывает и прячет тело. */
export interface Disclosure {
  /** Развёрнут ли блок. */
  isExpanded(): boolean;
  /**
   * Сворачивает или разворачивает тело. Когда сворачивается блок, внутри которого был фокус,
   * фокус возвращается кнопке-заголовку — иначе он потерялся бы со скрытым элементом.
   */
  setExpanded(expanded: boolean): void;
  /**
   * Разворачивает блок; с `focus` переводит фокус на `focusTarget` — даже если блок уже был
   * раскрыт. Так поле, скрытое под блоком, получает фокус по требованию приложения.
   */
  expand(options?: { readonly focus?: boolean }): void;
}

/** Создаёт свёртываемый блок из элементов DOM. Блок всегда начинается свёрнутым. */
export function createDisclosure(elements: DisclosureElements): Disclosure {
  const { toggle, body } = elements;
  const doc = toggle.ownerDocument;
  /** Развёрнут ли блок: состояние живёт здесь и в хранилище не сохраняется. */
  let expanded = false;

  /** Прячет или показывает тело по состоянию блока; стрелка разворачивается CSS по aria-expanded. */
  function apply(): void {
    body.hidden = !expanded;
    toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  }

  /** Переводит фокус на целевой элемент; у поля текста курсор встаёт в конец — дописывать строку. */
  function focusTarget(): void {
    const target = elements.focusTarget;
    if (target === undefined) {
      return;
    }
    target.focus();
    if (target instanceof HTMLTextAreaElement) {
      const end = target.value.length;
      target.setSelectionRange(end, end);
    }
  }

  function setExpanded(next: boolean): void {
    if (next === expanded) {
      return;
    }
    const active = doc.activeElement;
    const focusInside = active !== null && body.contains(active);
    expanded = next;
    apply();
    if (!expanded && focusInside) {
      toggle.focus();
    }
  }

  // Клик по заголовку раскрывает тело и переводит фокус на целевой элемент либо сворачивает тело.
  // Повторный клик двойного щелчка блок не сворачивает обратно.
  toggle.addEventListener('click', (event) => {
    if (event instanceof UIEvent && event.detail > 1) {
      return;
    }
    setExpanded(!expanded);
    if (expanded) {
      focusTarget();
    }
  });

  apply();

  return {
    isExpanded() {
      return expanded;
    },
    setExpanded,
    expand(options) {
      setExpanded(true);
      if (options?.focus === true) {
        focusTarget();
      }
    },
  };
}
