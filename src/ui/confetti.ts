/**
 * Хлопушка: праздничный салют конфетти, когда задача отмечена выполненной (app/createTodoApp.ts).
 *
 * Бумажки, кружки и ленточки вылетают из центра нажатой кнопки-отметки во все стороны с толчком
 * вверх, кувыркаются, падают под тяжестью и тают; от кнопки расходится кольцо. Салют рисуется
 * на холсте `canvas.confetti` поверх страницы: fixed на весь экран, не ловит нажатия. Холст
 * появляется с первым салютом и убирается, когда упадёт последняя бумажка; новый салют во время
 * прежнего добавляет бумажки на тот же холст. Каждый кадр — requestAnimationFrame; шаг времени
 * ограничен, поэтому после сна вкладки бумажки не прыгают. Цвета — токены палитры `--confetti-*`
 * (styles.css: в светлой теме темнее, в тёмной ярче), выбранные по теме страницы; без них —
 * запасная палитра.
 *
 * Модель бумажки — чистые функции `launchPiece`, `advancePiece` и `pieceAlpha`; страница —
 * только `createConfetti`. При prefers-reduced-motion: reduce салюта нет, как и прочих анимаций
 * страницы; без 2D-контекста или requestAnimationFrame (старый браузер) салюта тоже нет —
 * отметка задачи от этого не страдает.
 */
import { REDUCED_MOTION_QUERY } from './motion';

/** Запрос режима «меньше движения»: при нём салюта нет. */
export { REDUCED_MOTION_QUERY } from './motion';

/** Бумажек в одном салюте. */
export const CONFETTI_COUNT = 90;

/** Рассыпка салюта, секунды: бумажки вылетают не разом, а за это время — как из хлопушки. */
export const CONFETTI_STAGGER = 0.12;

/** Срок жизни бумажки — от и до, секунд; наибольший определяет, когда кончается салют. */
export const CONFETTI_MIN_LIFE = 1.3;
export const CONFETTI_MAX_LIFE = 2.1;

/** Больше столько бумажек одновременно не летит: новый салют вытесняет самые старые. */
export const CONFETTI_MAX_FLYING = 350;

/** Кольцо вокруг кнопки: срок жизни, секунды, радиус в начале (край кнопки) и в конце, px. */
const RING_LIFE = 0.4;
const RING_START = 14;
const RING_RADIUS = 56;

/** Начальная скорость бумажки — от и до, px/с. */
const MIN_SPEED = 240;
const MAX_SPEED = 720;
/** Толчок вверх, px/с: вычитается из вертикальной скорости — салют «стреляет» вверх. */
const LIFT = 200;
/** Сопротивление воздуха, 1/с: скорость затухает как e^(-t·DRAG). */
const DRAG = 2.2;
/** Тяжесть, px/с². */
const GRAVITY = 1100;
/** Боковое покачивание падающей бумажки, px/с. */
const SWAY = 45;
/** С этой доли жизни бумажка тает. */
const FADE_FROM = 0.65;
/** Наибольший шаг времени, секунды: после сна вкладки бумажки не прыгают. */
const MAX_STEP = 0.05;
/** Наибольшая плотность пикселей холста: выше бумажки не становятся, а холст дорожает. */
const MAX_RATIO = 2;

/** Токены палитры — по одному на цвет салюта. */
const COLOR_TOKENS: readonly string[] = [
  '--confetti-red',
  '--confetti-orange',
  '--confetti-yellow',
  '--confetti-green',
  '--confetti-blue',
  '--confetti-pink',
];

/** Запасная палитра — яркая, как тёмная тема страницы: токены не прочитались. */
const FALLBACK_COLORS: readonly string[] = ['#ff5d5d', '#ff9f1c', '#ffd166', '#7bd88f', '#53d8fb', '#ff70a6'];

/** Форма бумажки: листок, кружок или ленточка. */
export type ConfettiShape = 'paper' | 'dot' | 'ribbon';

/** Одна бумажка салюта. */
export interface ConfettiPiece {
  /** Положение, px, в координатах окна. */
  x: number;
  y: number;
  /** Скорость, px/с. */
  vx: number;
  vy: number;
  /** Ширина и высота, px; у кружка — диаметр. */
  width: number;
  height: number;
  color: string;
  shape: ConfettiShape;
  /** Поворот и скорость кувырка, рад и рад/с. */
  angle: number;
  spin: number;
  /** Фаза и скорость мерцания — бумажка переворачивается, рад и рад/с. */
  wobble: number;
  wobbleSpeed: number;
  /** Возраст и срок жизни, секунды; возраст меньше нуля — бумажка ещё не вылетела. */
  age: number;
  life: number;
}

/** Кольцо, расходящееся от кнопки. */
interface ConfettiRing {
  x: number;
  y: number;
  color: string;
  /** Возраст, секунды. */
  age: number;
}

/**
 * Задаёт бумажку, вылетающую из точки (x, y) в случайном направлении: цвет — заданный,
 * вылет — с задержкой delay секунд (рассыпка). random — источник случайности.
 */
export function launchPiece(
  x: number,
  y: number,
  color: string,
  delay: number,
  random: () => number = Math.random,
): ConfettiPiece {
  const direction = random() * Math.PI * 2;
  const speed = MIN_SPEED + random() * (MAX_SPEED - MIN_SPEED);
  const kind = random();
  const shape: ConfettiShape = kind < 0.15 ? 'ribbon' : kind < 0.4 ? 'dot' : 'paper';
  const width = shape === 'ribbon' ? 4 : shape === 'dot' ? 5 + random() * 3 : 6 + random() * 5;
  return {
    x,
    y,
    vx: Math.cos(direction) * speed,
    vy: Math.sin(direction) * speed * 0.85 - LIFT,
    width,
    height: shape === 'paper' ? 4 + random() * 3 : shape === 'ribbon' ? 12 + random() * 4 : width,
    color,
    shape,
    angle: random() * Math.PI * 2,
    spin: (random() - 0.5) * 20,
    wobble: random() * Math.PI * 2,
    wobbleSpeed: 6 + random() * 8,
    age: -delay,
    life: CONFETTI_MIN_LIFE + random() * (CONFETTI_MAX_LIFE - CONFETTI_MIN_LIFE),
  };
}

/**
 * Продвигает бумажку на dt секунд: сопротивление воздуха, тяжесть, кувырок и покачивание.
 * Бумажка, ещё не вылетевшая, только ждёт. Возвращает false, когда бумажка прожила свой срок.
 */
export function advancePiece(piece: ConfettiPiece, dt: number): boolean {
  piece.age += dt;
  if (piece.age < 0) {
    return true;
  }
  if (piece.age >= piece.life) {
    return false;
  }
  const damp = Math.exp(-DRAG * dt);
  piece.vx *= damp;
  piece.vy = piece.vy * damp + GRAVITY * dt;
  piece.wobble += piece.wobbleSpeed * dt;
  piece.angle += piece.spin * dt;
  piece.x += (piece.vx + Math.cos(piece.wobble) * SWAY) * dt;
  piece.y += piece.vy * dt;
  return true;
}

/** Прозрачность бумажки: 1, пока не наступило время таять, затем линейно до 0 к концу жизни. */
export function pieceAlpha(piece: ConfettiPiece): number {
  const fade = (piece.age - piece.life * FADE_FROM) / (piece.life * (1 - FADE_FROM));
  return fade <= 0 ? 1 : Math.max(0, 1 - fade);
}

/**
 * Читает палитру салюта из токенов страницы: токен подставляется в обычное свойство `color`
 * элемента-проб probe — так браузер сам разбирает var() и light-dark() по теме страницы,
 * и вычисленный цвет годится для холста. Токена нет или он не разобрался — цвет пропускается;
 * не прочитался ни один — запасная палитра.
 */
function readPalette(view: Window, probe: HTMLElement): readonly string[] {
  const base = view.getComputedStyle(probe).color.trim();
  const found: string[] = [];
  for (const token of COLOR_TOKENS) {
    probe.style.color = `var(${token})`;
    const color = view.getComputedStyle(probe).color.trim();
    // Цвет, равный цвету текста, — токена нет: подстановка не сработала и color унаследовался.
    if (color !== '' && color !== base && !color.includes('light-dark(')) {
      found.push(color);
    }
  }
  probe.style.color = '';
  return found.length === 0 ? FALLBACK_COLORS : found;
}

/** Рисует бумажку: листки и ленточки переворачиваются (сжимаются по высоте), кружок — весь. */
function drawPiece(context: CanvasRenderingContext2D, piece: ConfettiPiece): void {
  context.globalAlpha = pieceAlpha(piece);
  context.fillStyle = piece.color;
  context.save();
  context.translate(piece.x, piece.y);
  context.rotate(piece.angle);
  if (piece.shape === 'dot') {
    context.beginPath();
    context.arc(0, 0, piece.width / 2, 0, Math.PI * 2);
    context.fill();
  }
  else {
    context.scale(1, 0.25 + 0.75 * Math.abs(Math.cos(piece.wobble)));
    context.fillRect(-piece.width / 2, -piece.height / 2, piece.width, piece.height);
  }
  context.restore();
}

/** Рисует кольцо: расширяется от края кнопки, истончаясь и тая. */
function drawRing(context: CanvasRenderingContext2D, ring: ConfettiRing): void {
  const progress = ring.age / RING_LIFE;
  const eased = 1 - (1 - progress) * (1 - progress);
  context.globalAlpha = (1 - progress) * 0.8;
  context.strokeStyle = ring.color;
  context.lineWidth = 1 + 2 * (1 - progress);
  context.beginPath();
  context.arc(ring.x, ring.y, RING_START + RING_RADIUS * eased, 0, Math.PI * 2);
  context.stroke();
}

/** Хлопушка — салют из элемента. */
export interface Confetti {
  /**
   * Салют из центра элемента — кнопки-отметки задачи, которую только что отметили выполненной.
   * Положение элемента берётся в момент вызова: он должен быть ещё в документе.
   */
  burst(anchor: HTMLElement): void;
}

/** Настройки хлопушки. */
export interface ConfettiOptions {
  /** Палитра — по кругу на бумажки салюта; по умолчанию токены `--confetti-*` страницы. */
  readonly colors?: readonly string[];
}

/** Создаёт хлопушку, рисующую на документе doc. */
export function createConfetti(doc: Document, options: ConfettiOptions = {}): Confetti {
  const view = doc.defaultView;
  let canvas: HTMLCanvasElement | null = null;
  let context: CanvasRenderingContext2D | null = null;
  let palette: readonly string[] = options.colors ?? FALLBACK_COLORS;
  let pieces: ConfettiPiece[] = [];
  let rings: ConfettiRing[] = [];
  /** Ждущий кадр или null, когда салюта нет. */
  let frame: number | null = null;
  /** Момент прошлого кадра, мс; null — прошлого кадра не было и первый шаг нулевой. */
  let lastTime: number | null = null;
  let width = 0;
  let height = 0;

  /** prefers-reduced-motion: reduce — салюта нет; без matchMedia движение не ограничено. */
  function reducedMotion(): boolean {
    return typeof view?.matchMedia === 'function' && view.matchMedia(REDUCED_MOTION_QUERY).matches;
  }

  /** Готовит холст — один на все салюты, размером с окно; false — рисовать не на чем. */
  function prepare(): boolean {
    if (context !== null) {
      return true;
    }
    if (view === null || typeof view.requestAnimationFrame !== 'function') {
      return false;
    }
    const element = doc.createElement('canvas');
    element.className = 'confetti';
    element.setAttribute('aria-hidden', 'true');
    const ratio = Math.min(view.devicePixelRatio || 1, MAX_RATIO);
    width = view.innerWidth;
    height = view.innerHeight;
    element.width = Math.round(width * ratio);
    element.height = Math.round(height * ratio);
    const ctx = element.getContext('2d');
    if (ctx === null) {
      return false;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    doc.body.append(element);
    canvas = element;
    context = ctx;
    palette = options.colors ?? readPalette(view, element);
    return true;
  }

  /** Убирает холст: салют кончился. */
  function release(): void {
    canvas?.remove();
    canvas = null;
    context = null;
    lastTime = null;
  }

  /** Кадр салюта: двигает бумажки и кольца, рисует их и назначает следующий кадр, пока есть что рисовать. */
  function tick(time: number): void {
    frame = null;
    const ctx = context;
    if (ctx === null) {
      return;
    }
    const dt = lastTime === null ? 0 : Math.min(Math.max((time - lastTime) / 1000, 0), MAX_STEP);
    lastTime = time;
    pieces = pieces.filter((piece) => advancePiece(piece, dt));
    rings = rings.filter((ring) => {
      ring.age += dt;
      return ring.age < RING_LIFE;
    });
    ctx.clearRect(0, 0, width, height);
    for (const ring of rings) {
      drawRing(ctx, ring);
    }
    for (const piece of pieces) {
      if (piece.age >= 0) {
        drawPiece(ctx, piece);
      }
    }
    if (pieces.length === 0 && rings.length === 0) {
      release();
      return;
    }
    frame = view?.requestAnimationFrame(tick) ?? null;
  }

  return {
    burst(anchor) {
      if (view === null || reducedMotion() || !prepare()) {
        return;
      }
      const rect = anchor.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const fresh: ConfettiPiece[] = [];
      for (let index = 0; index < CONFETTI_COUNT; index++) {
        fresh.push(
          launchPiece(x, y, palette[index % palette.length] ?? '', (index / CONFETTI_COUNT) * CONFETTI_STAGGER),
        );
      }
      rings.push({ x, y, color: palette[0] ?? '', age: 0 });
      pieces = [...pieces, ...fresh].slice(-CONFETTI_MAX_FLYING);
      if (frame === null) {
        frame = view.requestAnimationFrame(tick);
      }
    },
  };
}
