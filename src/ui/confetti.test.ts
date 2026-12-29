import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CONFETTI_COUNT,
  CONFETTI_MAX_FLYING,
  CONFETTI_MAX_LIFE,
  CONFETTI_MIN_LIFE,
  CONFETTI_STAGGER,
  REDUCED_MOTION_QUERY,
  advancePiece,
  createConfetti,
  launchPiece,
  pieceAlpha,
} from './confetti';
import type { ConfettiPiece } from './confetti';

const COLORS: readonly string[] = ['#ff0000', '#00ff00', '#0000ff'];
const FRAME_MS = 16;
/** Момент первого кадра, мс: шаг первого кадра нулевой — бумажки ещё на месте кнопки. */
const START_MS = 1000;
/** За это время вылетают все бумажки салюта (рассыпка — CONFETTI_STAGGER; первый кадр шага не делает) и ни одна не тает. */
const ALL_FLYING_MS = CONFETTI_STAGGER * 1000 + 2 * FRAME_MS;
/** Центр кнопки-отметки — DOMRect(100, 200, 28, 28). */
const CENTER_X = 114;
const CENTER_Y = 214;

/** Вызов метода фейкового контекста. */
interface ContextCall {
  readonly name: string;
  readonly args: readonly unknown[];
}

/** Присвоение свойства фейкового контекста — например, fillStyle или globalAlpha. */
interface ContextSet {
  readonly name: string;
  readonly value: unknown;
}

/** Фейковый 2D-контекст: вызовы и присвоения записываются, ничего не рисуется. */
function stubContext(): { calls: ContextCall[]; sets: ContextSet[] } {
  const calls: ContextCall[] = [];
  const sets: ContextSet[] = [];
  const values: Record<string, unknown> = {};
  const context = new Proxy<Record<string, unknown>>(values, {
    get(target, property) {
      if (typeof property !== 'string') {
        return undefined;
      }
      if (property in target) {
        return target[property];
      }
      return (...args: unknown[]) => {
        calls.push({ name: property, args });
      };
    },
    set(_target, property, value) {
      if (typeof property === 'string') {
        sets.push({ name: property, value });
      }
      return true;
    },
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  );
  return { calls, sets };
}

/** Кадры по запросу: requestAnimationFrame кладёт колбэк в очередь, кадр наступает по fire(). */
interface Frames {
  /** Наступает следующий кадр — через FRAME_MS после предыдущего. */
  fire(): void;
  /** Наступает столько кадров, сколько проходит в durationMs. */
  advance(durationMs: number): void;
  /** Число ждущих кадров. */
  pending(): number;
}

function stubFrames(view: Window): Frames {
  const queue: FrameRequestCallback[] = [];
  /** Момент последнего кадра, мс; первый кадр — START_MS. */
  let time = START_MS - FRAME_MS;
  vi.spyOn(view, 'requestAnimationFrame').mockImplementation((callback: FrameRequestCallback) => {
    queue.push(callback);
    return queue.length;
  });
  const fire = (): void => {
    time += FRAME_MS;
    queue.shift()?.(time);
  };
  return {
    fire,
    advance(durationMs) {
      for (let i = 0; i < Math.floor(durationMs / FRAME_MS); i++) {
        fire();
      }
    },
    pending() {
      return queue.length;
    },
  };
}

/** Окно документа: именно у него хлопушка берёт кадры, палитру и настройки. */
function host(): Window {
  const view = document.defaultView;
  if (view === null) {
    throw new Error('document without a window');
  }
  return view;
}

/** Кнопка-отметка в документе: прямоугольник 28×28 в точке (100, 200). */
function makeAnchor(): HTMLButtonElement {
  const anchor = document.createElement('button');
  document.body.append(anchor);
  vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 200, 28, 28));
  return anchor;
}

/** Бумажки, нарисованные в кадре: листки и ленточки — fillRect, кружки — arc + fill. */
function drawnPieces(calls: readonly ContextCall[]): number {
  return calls.filter((call) => call.name === 'fillRect' || call.name === 'fill').length;
}

/** Кольца, нарисованные в кадре. */
function drawnRings(calls: readonly ContextCall[]): number {
  return calls.filter((call) => call.name === 'stroke').length;
}

/** Положения бумажек в кадре — куда контекст перешёл перед рисованием. */
function positions(calls: readonly ContextCall[]): [number, number][] {
  return calls
    .filter((call) => call.name === 'translate')
    .map((call) => [Number(call.args[0]), Number(call.args[1])]);
}

/** Значения, присвоенные свойству контекста. */
function assigned(sets: readonly ContextSet[], name: string): unknown[] {
  return sets.filter((set) => set.name === name).map((set) => set.value);
}

/** Прогоняет кадры, пока не пройдёт durationMs, и оставляет в записи только последний кадр. */
function run(frames: Frames, context: { calls: ContextCall[]; sets: ContextSet[] }, durationMs: number): void {
  frames.advance(durationMs - FRAME_MS);
  context.calls.length = 0;
  context.sets.length = 0;
  frames.fire();
}

describe('launchPiece', () => {
  it('выпускает бумажку из точки с заданным цветом и задержкой; жизнь — в пределах срока', () => {
    const piece = launchPiece(30, 40, '#abc', 0.05, () => 0.5);

    expect(piece.x).toBe(30);
    expect(piece.y).toBe(40);
    expect(piece.color).toBe('#abc');
    expect(piece.age).toBe(-0.05);
    expect(piece.life).toBeGreaterThanOrEqual(CONFETTI_MIN_LIFE);
    expect(piece.life).toBeLessThanOrEqual(CONFETTI_MAX_LIFE);
  });

  it('направление — во все стороны, с толчком вверх: вверх бумажки летят быстрее, чем вниз', () => {
    const right = launchPiece(0, 0, 'c', 0, () => 0);
    const down = launchPiece(0, 0, 'c', 0, () => 0.25);
    const left = launchPiece(0, 0, 'c', 0, () => 0.5);
    const up = launchPiece(0, 0, 'c', 0, () => 0.75);

    expect(right.vx).toBeGreaterThan(0);
    expect(right.vy).toBeLessThan(0);
    expect(down.vx).toBeCloseTo(0);
    expect(down.vy).toBeGreaterThan(0);
    expect(left.vx).toBeLessThan(0);
    expect(up.vy).toBeLessThan(0);
    expect(Math.abs(up.vy)).toBeGreaterThan(down.vy);
  });

  it('форма — листок, кружок (ширина равна высоте) или ленточка (высокая и узкая)', () => {
    const paper = launchPiece(0, 0, 'c', 0, () => 0.5);
    const dot = launchPiece(0, 0, 'c', 0, () => 0.2);
    const ribbon = launchPiece(0, 0, 'c', 0, () => 0.1);

    expect(paper.shape).toBe('paper');
    expect(dot.shape).toBe('dot');
    expect(dot.width).toBe(dot.height);
    expect(ribbon.shape).toBe('ribbon');
    expect(ribbon.height).toBeGreaterThan(ribbon.width);
  });
});

describe('advancePiece', () => {
  /** Неподвижная бумажка сроком life секунд. */
  function still(life: number): ConfettiPiece {
    return {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      width: 8,
      height: 5,
      color: '#ffffff',
      shape: 'paper',
      angle: 0,
      spin: 0,
      wobble: 0,
      wobbleSpeed: 0,
      age: 0,
      life,
    };
  }

  it('тяжесть разгоняет бумажку вниз, сопротивление воздуха гасит скорость, кувырок и мерцание идут', () => {
    const piece: ConfettiPiece = { ...still(2), vx: 300, spin: 3, wobbleSpeed: 4 };

    expect(advancePiece(piece, 0.1)).toBe(true);

    expect(piece.vy).toBeGreaterThan(0);
    expect(piece.y).toBeGreaterThan(0);
    expect(piece.vx).toBeGreaterThan(0);
    expect(piece.vx).toBeLessThan(300);
    expect(piece.x).toBeGreaterThan(0);
    expect(piece.age).toBeCloseTo(0.1);
    expect(piece.angle).toBeCloseTo(0.3);
    expect(piece.wobble).toBeCloseTo(0.4);
  });

  it('ещё не вылетевшая бумажка (возраст меньше нуля) только ждёт и не двигается', () => {
    const piece: ConfettiPiece = { ...still(2), age: -0.05 };

    expect(advancePiece(piece, 0.02)).toBe(true);

    expect(piece.age).toBeCloseTo(-0.03);
    expect(piece.x).toBe(0);
    expect(piece.y).toBe(0);
  });

  it('прожившая срок бумажка исчезает — false', () => {
    const piece = still(1);

    expect(advancePiece(piece, 0.999)).toBe(true);
    expect(advancePiece(piece, 0.002)).toBe(false);
  });
});

describe('pieceAlpha', () => {
  it('пока не время таять — 1; за последнюю треть жизни — линейно до 0', () => {
    const piece: ConfettiPiece = { ...launchPiece(0, 0, 'c', 0, () => 0.5), life: 2 };

    expect(pieceAlpha({ ...piece, age: 0 })).toBe(1);
    expect(pieceAlpha({ ...piece, age: 1.3 })).toBe(1);
    expect(pieceAlpha({ ...piece, age: 1.65 })).toBeCloseTo(0.5);
    expect(pieceAlpha({ ...piece, age: 2 })).toBe(0);
  });
});

describe('createConfetti', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('burst: один холст canvas.confetti[aria-hidden] размером с окно и кадр; второй салют летит на том же холсте', () => {
    const view = host();
    vi.spyOn(view, 'devicePixelRatio', 'get').mockReturnValue(3);
    const frames = stubFrames(view);
    const context = stubContext();
    const confetti = createConfetti(document, { colors: COLORS });
    const anchor = makeAnchor();

    confetti.burst(anchor);

    const canvas = document.querySelector<HTMLCanvasElement>('canvas.confetti');
    expect(canvas).not.toBeNull();
    expect(canvas?.getAttribute('aria-hidden')).toBe('true');
    // Плотность пикселей холста не выше 2: у устройства с 3 обрезается.
    expect(canvas?.width).toBe(view.innerWidth * 2);
    expect(canvas?.height).toBe(view.innerHeight * 2);
    expect(context.calls).toContainEqual({ name: 'setTransform', args: [2, 0, 0, 2, 0, 0] });
    expect(frames.pending()).toBe(1);

    confetti.burst(anchor);

    expect(document.querySelectorAll('canvas.confetti').length).toBe(1);
    expect(frames.pending()).toBe(1);
  });

  it('кадры: бумажки вылетают из центра кнопки, досыпая за CONFETTI_STAGGER; от кнопки расходится кольцо', () => {
    const frames = stubFrames(host());
    const context = stubContext();
    const confetti = createConfetti(document, { colors: COLORS });
    confetti.burst(makeAnchor());

    // Первый кадр: шаг нулевой — на месте кнопки первая бумажка и кольцо.
    frames.fire();
    expect(drawnPieces(context.calls)).toBe(1);
    expect(drawnRings(context.calls)).toBe(1);
    expect(positions(context.calls)).toEqual([[CENTER_X, CENTER_Y]]);
    expect(frames.pending()).toBe(1);

    // Кадр спустя FRAME_MS: вылетели бумажки без задержки и с короткой — все ещё у кнопки.
    frames.fire();
    const early = positions(context.calls);
    expect(early.length).toBeGreaterThan(1);
    expect(early.length).toBeLessThan(CONFETTI_COUNT);
    for (const [x, y] of early) {
      expect(Math.abs(x - CENTER_X)).toBeLessThan(20);
      expect(Math.abs(y - CENTER_Y)).toBeLessThan(20);
    }

    // За ALL_FLYING_MS вылетели все: по бумажке на каждую, в каждом кадре; кольцо ещё живо.
    run(frames, context, ALL_FLYING_MS);
    expect(drawnPieces(context.calls)).toBe(CONFETTI_COUNT);
    expect(drawnRings(context.calls)).toBe(1);
    expect(frames.pending()).toBe(1);
  });

  it('цвета: бумажки раскрашены палитрой по кругу, кольцо — первым цветом', () => {
    const frames = stubFrames(host());
    const context = stubContext();
    const confetti = createConfetti(document, { colors: COLORS });
    confetti.burst(makeAnchor());

    run(frames, context, ALL_FLYING_MS);

    const fills = assigned(context.sets, 'fillStyle');
    expect(fills.length).toBe(CONFETTI_COUNT);
    expect(new Set(fills)).toEqual(new Set(COLORS));
    expect(new Set(assigned(context.sets, 'strokeStyle'))).toEqual(new Set([COLORS[0]]));
  });

  it('бумажки тают: ближе к концу жизни прозрачность падает, но не выходит за пределы от 0 до 1', () => {
    const frames = stubFrames(host());
    const context = stubContext();
    const confetti = createConfetti(document, { colors: COLORS });
    confetti.burst(makeAnchor());

    run(frames, context, CONFETTI_MAX_LIFE * 1000 - 200);

    const alphas = assigned(context.sets, 'globalAlpha');
    expect(alphas.length).toBeGreaterThan(0);
    expect(alphas.every((alpha) => typeof alpha === 'number' && alpha > 0 && alpha <= 1)).toBe(true);
    expect(alphas.some((alpha) => typeof alpha === 'number' && alpha < 1)).toBe(true);
  });

  it('салют кончается: после CONFETTI_MAX_LIFE секунд ничего не рисуется, кадр не запрашивается, холст убран', () => {
    const frames = stubFrames(host());
    const context = stubContext();
    const confetti = createConfetti(document, { colors: COLORS });
    confetti.burst(makeAnchor());

    run(frames, context, (CONFETTI_MAX_LIFE + 0.5) * 1000);

    expect(drawnPieces(context.calls)).toBe(0);
    expect(drawnRings(context.calls)).toBe(0);
    expect(frames.pending()).toBe(0);
    expect(document.querySelector('canvas.confetti')).toBeNull();

    // Новый салют после перерыва — новый холст.
    confetti.burst(makeAnchor());
    expect(document.querySelector('canvas.confetti')).not.toBeNull();
    expect(frames.pending()).toBe(1);
  });

  it('одновременно летит не больше CONFETTI_MAX_FLYING бумажек: новый салют вытесняет самые старые', () => {
    const frames = stubFrames(host());
    const context = stubContext();
    const confetti = createConfetti(document, { colors: COLORS });
    const anchor = makeAnchor();
    for (let i = 0; i < Math.ceil(CONFETTI_MAX_FLYING / CONFETTI_COUNT) + 1; i++) {
      confetti.burst(anchor);
    }

    run(frames, context, ALL_FLYING_MS);

    expect(drawnPieces(context.calls)).toBe(CONFETTI_MAX_FLYING);
  });

  it('палитра по умолчанию — токены --confetti-* страницы, уже выбранные темой', () => {
    const view = host();
    // Браузер разбирает var(--token) в свойстве color элемента-пробы: подстановка → готовый цвет.
    const colors: Record<string, string> = {
      'var(--confetti-red)': 'rgb(229, 72, 77)',
      'var(--confetti-blue)': ' rgb(45, 156, 219) ',
    };
    let probe: HTMLElement | null = null;
    const style = {
      get color(): string {
        return probe === null ? '' : (colors[probe.style.color] ?? '');
      },
    } as unknown as CSSStyleDeclaration;
    vi.spyOn(view, 'getComputedStyle').mockImplementation((element) => {
      probe = element instanceof HTMLElement ? element : null;
      return style;
    });
    const frames = stubFrames(view);
    const context = stubContext();
    const confetti = createConfetti(document);
    confetti.burst(makeAnchor());

    run(frames, context, ALL_FLYING_MS);

    expect(new Set(assigned(context.sets, 'fillStyle'))).toEqual(new Set(['rgb(229, 72, 77)', 'rgb(45, 156, 219)']));
    // Подстановка с элемента-пробы (холста) снята.
    expect(document.querySelector<HTMLCanvasElement>('canvas.confetti')?.style.color).toBe('');
  });

  it('токен, который браузер не разобрал (var(), light-dark()) или не нашёл, — не цвет: пропускается', () => {
    const view = host();
    const colors: Record<string, string> = {
      'var(--confetti-red)': 'light-dark(#e5484d, #ff5d5d)',
      'var(--confetti-orange)': 'rgb(240, 140, 0)',
    };
    let probe: HTMLElement | null = null;
    const style = {
      get color(): string {
        return probe === null ? '' : (colors[probe.style.color] ?? 'rgb(1, 2, 3)');
      },
    } as unknown as CSSStyleDeclaration;
    vi.spyOn(view, 'getComputedStyle').mockImplementation((element) => {
      probe = element instanceof HTMLElement ? element : null;
      return style;
    });
    const frames = stubFrames(view);
    const context = stubContext();
    const confetti = createConfetti(document);
    confetti.burst(makeAnchor());

    run(frames, context, ALL_FLYING_MS);

    // Прочитанные токены: только оранжевый; красный не разобрался, остальные унаследовались.
    // Кольцо — первый цвет палитры, им стал он.
    expect(assigned(context.sets, 'fillStyle').every((fill) => fill === 'rgb(240, 140, 0)')).toBe(true);
    expect(new Set(assigned(context.sets, 'strokeStyle'))).toEqual(new Set(['rgb(240, 140, 0)']));
  });

  it('без токенов в странице — запасная палитра: бумажки цветные, не пустые', () => {
    const frames = stubFrames(host());
    const context = stubContext();
    const confetti = createConfetti(document);
    confetti.burst(makeAnchor());

    run(frames, context, ALL_FLYING_MS);

    const fills = new Set(assigned(context.sets, 'fillStyle'));
    expect(fills.size).toBeGreaterThan(3);
    expect(fills.has('')).toBe(false);
  });

  it('prefers-reduced-motion: reduce — салюта нет: ни холста, ни кадров', () => {
    const view = host();
    const queries: string[] = [];
    const matchMedia = view.matchMedia.bind(view);
    vi.spyOn(view, 'matchMedia').mockImplementation((query: string) => {
      queries.push(query);
      const list = matchMedia(query);
      Object.defineProperty(list, 'matches', { value: true, configurable: true });
      return list;
    });
    const frames = stubFrames(view);
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const confetti = createConfetti(document, { colors: COLORS });

    confetti.burst(makeAnchor());

    expect(queries).toEqual([REDUCED_MOTION_QUERY]);
    expect(getContext).not.toHaveBeenCalled();
    expect(document.querySelector('canvas.confetti')).toBeNull();
    expect(frames.pending()).toBe(0);
  });

  it('без 2D-контекста (canvas недоступен) салюта нет, холст не остаётся в документе', () => {
    const view = host();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const frames = stubFrames(view);
    const confetti = createConfetti(document, { colors: COLORS });

    confetti.burst(makeAnchor());

    expect(document.querySelector('canvas.confetti')).toBeNull();
    expect(frames.pending()).toBe(0);
  });

  it('без requestAnimationFrame (старый браузер) салюта нет', () => {
    const view = host();
    Object.defineProperty(view, 'requestAnimationFrame', { value: undefined, configurable: true, writable: true });
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const confetti = createConfetti(document, { colors: COLORS });

    confetti.burst(makeAnchor());

    expect(getContext).not.toHaveBeenCalled();
    expect(document.querySelector('canvas.confetti')).toBeNull();
    Reflect.deleteProperty(view, 'requestAnimationFrame');
  });
});
