import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SLIDE_EASING,
  SLIDE_FULL_DISTANCE_PX,
  SLIDE_MAX_MS,
  SLIDE_MIN_MS,
  createDomMotion,
  slideDurationMs,
} from './motion';

/** Фейковая анимация: запоминает только отмену — её вызывает новая анимация того же элемента. */
function fakeAnimation(): Animation {
  return { cancel: vi.fn() } as unknown as Animation;
}

describe('slideDurationMs', () => {
  it('на месте — SLIDE_MIN_MS; растёт с расстоянием до SLIDE_MAX_MS и дальше не растёт', () => {
    expect(slideDurationMs(0)).toBe(SLIDE_MIN_MS);
    expect(slideDurationMs(-SLIDE_FULL_DISTANCE_PX / 2)).toBe(Math.round((SLIDE_MIN_MS + SLIDE_MAX_MS) / 2));
    expect(slideDurationMs(SLIDE_FULL_DISTANCE_PX)).toBe(SLIDE_MAX_MS);
    expect(slideDurationMs(-99_999)).toBe(SLIDE_MAX_MS);
  });
});

describe('createDomMotion', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('slideFrom: анимация transform от смещения к нулю — длительность по расстоянию, плавное торможение', () => {
    const animate = vi.spyOn(Element.prototype, 'animate').mockReturnValue(fakeAnimation());
    const element = document.createElement('li');
    const motion = createDomMotion(document);

    motion.slideFrom(element, -120);

    expect(animate).toHaveBeenCalledTimes(1);
    expect(animate.mock.calls[0]?.[0]).toEqual([{ transform: 'translateY(-120px)' }, { transform: 'none' }]);
    expect(animate.mock.calls[0]?.[1]).toEqual({ duration: slideDurationMs(-120), easing: SLIDE_EASING });
  });

  it('новая анимация элемента отменяет прежнюю: быстрые повторные изменения не копят эффектов', () => {
    const first = fakeAnimation();
    const second = fakeAnimation();
    const animate = vi.spyOn(Element.prototype, 'animate').mockReturnValueOnce(first).mockReturnValueOnce(second);
    const element = document.createElement('li');
    const motion = createDomMotion(document);

    motion.slideFrom(element, 60);
    motion.slideFrom(element, -60);

    expect(animate).toHaveBeenCalledTimes(2);
    expect(first.cancel).toHaveBeenCalledTimes(1);
    expect(second.cancel).not.toHaveBeenCalled();
    // Анимации разных элементов не мешают друг другу.
    const other = document.createElement('li');
    motion.slideFrom(other, 10);
    expect(second.cancel).not.toHaveBeenCalled();
  });

  it('prefers-reduced-motion: reduce — Element.animate не вызывается', () => {
    const view = document.defaultView;
    if (view === null) {
      throw new Error('document without a window');
    }
    const matchMedia = view.matchMedia.bind(view);
    vi.spyOn(view, 'matchMedia').mockImplementation((query: string) => {
      const list = matchMedia(query);
      Object.defineProperty(list, 'matches', { value: true, configurable: true });
      return list;
    });
    const animate = vi.spyOn(Element.prototype, 'animate').mockReturnValue(fakeAnimation());

    createDomMotion(document).slideFrom(document.createElement('li'), 300);

    expect(animate).not.toHaveBeenCalled();
  });

  it('без Element.animate (старый браузер) ничего не происходит и ошибки нет', () => {
    const element = document.createElement('li');
    Object.defineProperty(element, 'animate', { value: undefined, configurable: true });

    expect(() => createDomMotion(document).slideFrom(element, 300)).not.toThrow();
  });
});
