/**
 * Анимации элементов — тонкая обёртка над Web Animations API (`Element.animate`).
 *
 * Представления получают её зависимостью (`createTodoView(elements, { motion })`), поэтому в тестах
 * она заменяется записывающим фейком и `Element.animate` не нужен. Анимации не трогают встроенные
 * стили и классы: перетаскивание строк списка работает с `transform` тех же элементов. Новая анимация
 * элемента отменяет прежнюю — быстрые повторные изменения не копят эффектов. При
 * prefers-reduced-motion: reduce и без Element.animate (старый браузер) ничего не анимируется.
 */

/** Запрос режима «меньше движения»: при нём анимаций нет. */
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** Длительность скольжения — от и до, мс: чем дальше едет элемент, тем дольше. */
export const SLIDE_MIN_MS = 280;
export const SLIDE_MAX_MS = 520;
/** Начиная с этого расстояния скольжение принимает наибольшую длительность, px. */
export const SLIDE_FULL_DISTANCE_PX = 480;
/** Плавное торможение в конце: строка мягко встаёт на место. */
export const SLIDE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

/** Анимации элементов. */
export interface Motion {
  /**
   * Плавно привозит элемент на его текущее место из смещения на offsetPx пикселей вниз
   * (FLIP: смещение — разница между прежним и новым положением элемента).
   */
  slideFrom(element: HTMLElement, offsetPx: number): void;
}

/** Длительность скольжения на offsetPx пикселей, мс. */
export function slideDurationMs(offsetPx: number): number {
  const share = Math.min(Math.abs(offsetPx), SLIDE_FULL_DISTANCE_PX) / SLIDE_FULL_DISTANCE_PX;
  return Math.round(SLIDE_MIN_MS + (SLIDE_MAX_MS - SLIDE_MIN_MS) * share);
}

/** Создаёт анимации на документе doc — через Element.animate. */
export function createDomMotion(doc: Document): Motion {
  const view = doc.defaultView;
  /** Текущая анимация элемента: новая отменяет её. */
  const running = new WeakMap<HTMLElement, Animation>();

  function play(element: HTMLElement, keyframes: Keyframe[], durationMs: number): void {
    if (view === null || typeof element.animate !== 'function' || typeof view.matchMedia !== 'function') {
      return;
    }
    if (view.matchMedia(REDUCED_MOTION_QUERY).matches) {
      return;
    }
    running.get(element)?.cancel();
    const animation = element.animate(keyframes, { duration: durationMs, easing: SLIDE_EASING });
    running.set(element, animation);
  }

  return {
    slideFrom(element, offsetPx) {
      play(element, [{ transform: `translateY(${offsetPx}px)` }, { transform: 'none' }], slideDurationMs(offsetPx));
    },
  };
}
