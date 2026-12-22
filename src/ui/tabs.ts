/** Описание одной вкладки: кнопка и панель, которую она показывает. */
export interface TabDefinition {
  readonly id: string;
  readonly button: HTMLButtonElement;
  readonly panel: HTMLElement;
}

/** Переключатель вкладок. */
export interface Tabs {
  /** Показывает вкладку с заданным id; неизвестный id игнорируется. */
  select(id: string): void;
  /** id активной вкладки. */
  activeId(): string;
}

/**
 * Создаёт переключатель вкладок по разметке с role="tablist".
 * Активная вкладка помечается aria-selected, остальным кнопкам ставится tabindex="-1",
 * неактивные панели скрываются через hidden.
 * Поддерживаются клик и клавиши ← → Home End на кнопках.
 * onChange вызывается только при смене вкладки.
 */
export function createTabs(
  tabs: readonly TabDefinition[],
  onChange?: (id: string) => void,
): Tabs {
  const byId = new Map(tabs.map((tab) => [tab.id, tab] as const));
  const initial = tabs.find((tab) => tab.button.getAttribute('aria-selected') === 'true');
  let active = initial?.id ?? tabs[0]?.id ?? '';

  function apply() {
    for (const tab of tabs) {
      const isActive = tab.id === active;
      tab.button.setAttribute('aria-selected', isActive ? 'true' : 'false');
      tab.button.tabIndex = isActive ? 0 : -1;
      tab.panel.hidden = !isActive;
    }
  }

  function select(id: string, focus: boolean) {
    const tab = byId.get(id);
    if (tab === undefined) {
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
    const count = tabs.length;
    if (count === 0) {
      return;
    }
    const index = tabs.findIndex((tab) => tab.id === active);
    const next = tabs[(index + delta + count) % count];
    if (next !== undefined) {
      select(next.id, true);
    }
  }

  for (const tab of tabs) {
    tab.button.addEventListener('click', () => select(tab.id, false));
    tab.button.addEventListener('keydown', (event) => {
      const first = tabs[0];
      const last = tabs[tabs.length - 1];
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

  apply();

  return {
    select(id) {
      select(id, false);
    },
    activeId() {
      return active;
    },
  };
}
