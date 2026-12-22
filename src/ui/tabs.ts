/** Описание одной вкладки: кнопка и панель, которую она показывает. */
export interface TabDefinition {
  readonly id: string;
  readonly button: HTMLButtonElement;
  readonly panel: HTMLElement;
}

/** Переключатель вкладок. */
export interface Tabs {
  /** Показывает вкладку с заданным id; неизвестный и скрытый id игнорируется. */
  select(id: string): void;
  /** id активной вкладки — всегда из видимых. */
  activeId(): string;
  /**
   * Скрывает вкладки с заданными id: их кнопки не показываются, клавиши их пропускают.
   * Активная вкладка скрыта — открывается первая видимая, как при обычном переключении.
   * Скрыть все вкладки нельзя: такой список игнорируется.
   */
  setHidden(ids: readonly string[]): void;
}

/**
 * Создаёт переключатель вкладок по разметке с role="tablist".
 * Активная вкладка помечается aria-selected, остальным кнопкам ставится tabindex="-1",
 * неактивные панели скрываются через hidden.
 * Поддерживаются клик и клавиши ← → Home End на кнопках; скрытые вкладки клавиши пропускают.
 * onChange вызывается только при смене вкладки.
 */
export function createTabs(
  tabs: readonly TabDefinition[],
  onChange?: (id: string) => void,
): Tabs {
  const byId = new Map(tabs.map((tab) => [tab.id, tab] as const));
  const initial = tabs.find((tab) => tab.button.getAttribute('aria-selected') === 'true');
  let active = initial?.id ?? tabs[0]?.id ?? '';
  let hidden = new Set<string>();

  /** Видимые вкладки в порядке переключателя. */
  function visible(): readonly TabDefinition[] {
    return tabs.filter((tab) => !hidden.has(tab.id));
  }

  function apply() {
    for (const tab of tabs) {
      const isActive = tab.id === active;
      tab.button.setAttribute('aria-selected', isActive ? 'true' : 'false');
      tab.button.tabIndex = isActive ? 0 : -1;
      tab.button.hidden = hidden.has(tab.id);
      tab.panel.hidden = !isActive;
    }
  }

  function select(id: string, focus: boolean) {
    const tab = byId.get(id);
    if (tab === undefined || hidden.has(id)) {
      return;
    }
    const changed = id !== active;
    active = id;
    apply();
    if (focus) {
      tab.button.focus();
    }
    if (changed) {
      onChange?.(id);
    }
  }

  function move(delta: number) {
    const shown = visible();
    const count = shown.length;
    if (count === 0) {
      return;
    }
    const index = shown.findIndex((tab) => tab.id === active);
    const next = shown[(index + delta + count) % count];
    if (next !== undefined) {
      select(next.id, true);
    }
  }

  for (const tab of tabs) {
    tab.button.addEventListener('click', () => select(tab.id, false));
    tab.button.addEventListener('keydown', (event) => {
      const shown = visible();
      const first = shown[0];
      const last = shown[shown.length - 1];
      switch (event.key) {
        case 'ArrowRight':
          event.preventDefault();
          move(1);
          break;
        case 'ArrowLeft':
          event.preventDefault();
          move(-1);
          break;
        case 'Home':
          event.preventDefault();
          if (first !== undefined) {
            select(first.id, true);
          }
          break;
        case 'End':
          event.preventDefault();
          if (last !== undefined) {
            select(last.id, true);
          }
          break;
        default:
          break;
      }
    });
  }

  function setHidden(ids: readonly string[]): void {
    const next = new Set(ids);
    // Скрыть все вкладки нельзя: переключатель всегда что-то показывает.
    if (!tabs.some((tab) => !next.has(tab.id))) {
      return;
    }
    hidden = next;
    if (hidden.has(active)) {
      const first = visible()[0];
      if (first !== undefined) {
        select(first.id, false);
      }
    }
    apply();
  }

  apply();

  return {
    select(id) {
      select(id, false);
    },
    activeId() {
      return active;
    },
    setHidden,
  };
}
