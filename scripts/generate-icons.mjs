// Генерирует иконки PWA в public/icons — без зависимостей: фигуры растеризуются суперсэмплингом
// по знаковым расстояниям, PNG кодируется средствами Node (zlib).
//
//   node scripts/generate-icons.mjs
//
// Чертёж задан один раз в системе координат 512×512; тот же чертёж используется для icon.svg.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.resolve(import.meta.dirname, '../public/icons');

// Палитра — цвета приложения (переменные в src/styles.css).
const PALETTE = {
  background: '#161411', // --color-bg
  face: '#53d8fb', // --color-accent
  hands: '#1f1c18', // --color-surface
};

// Чертёж иконки в координатах 512×512: часы на скруглённом квадрате.
const DESIGN = {
  size: 512,
  corner: 116, // радиус скругления фона
  face: 176, // радиус циферблата
  tick: { orbit: 134, radius: 13 }, // метки на 12, 3, 6 и 9 часов
  hour: { angle: -60, length: 92, width: 18 }, // часовая стрелка — на «10»
  minute: { angle: 60, length: 132, width: 14 }, // минутная стрелка — на «2»
  hub: 22, // ось стрелок
};

// Что генерируем: файл, размер, форма фона и масштаб часов относительно чертежа.
// Без скруглений — фон во всю сторону (форму задаёт система: маска Android, iOS);
// у maskable-иконки часы вписаны в безопасную зону — круг диаметром 80 % стороны.
const ICONS = [
  { file: 'icon-192.png', size: 192, rounded: true, scale: 1 },
  { file: 'icon-512.png', size: 512, rounded: true, scale: 1 },
  { file: 'icon-maskable-512.png', size: 512, rounded: false, scale: 0.8 },
  { file: 'apple-touch-icon.png', size: 180, rounded: false, scale: 1 },
];

// Значки ярлыков манифеста (shortcuts) — по одному на вкладку, кроме «Режима дня»:
// акцентный знак на том же тёмном скруглённом квадрате, что и у иконки приложения.
// Размер 96×96 — тот, что показывает браузер в меню ярлыков.
const SHORTCUTS = [
  { file: 'shortcut-todo-96.png', size: 96, glyph: 'todo' },
  { file: 'shortcut-daily-96.png', size: 96, glyph: 'daily' },
  { file: 'shortcut-shopping-96.png', size: 96, glyph: 'shopping' },
];

// Значки ярлыков повторяют иконки вкладок (lucide): чертёж задан на той же сетке 24×24
// и переводится в координаты чертежа. GLYPH_FIT — доля стороны квадрата, которую занимает
// сетка: остальное — поля от края. Масштаб слоя — величина, обратная ей: слой с масштабом k
// показывает окно чертежа шириной 512·k (у maskable-иконки, наоборот, 0,8 приближает часы).
const GRID = DESIGN.size / 24;
const GLYPH_FIT = 0.82;
const STROKE = GRID; // толщина линии — 1 клетка сетки, как у иконок вкладок

const SAMPLES = 3; // субпикселей на сторону — 9 выборок на пиксель

function hexToRgb(hex) {
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
}

/** Знаковое расстояние до прямоугольника со скруглёнными углами (центр c, полустроны h, радиус r). */
function sdRoundRect(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - hw + r;
  const qy = Math.abs(y - cy) - hh + r;
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
}

/** Знаковое расстояние до круга радиуса r с центром в точке. */
function sdCircle(x, y, cx, cy, r) {
  return Math.hypot(x - cx, y - cy) - r;
}

/** Знаковое расстояние до отрезка с круглыми концами; вырожденный отрезок — круг. */
function sdCapsule(x, y, ax, ay, bx, by, r) {
  const pax = x - ax;
  const pay = y - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const length = bax * bax + bay * bay;
  if (length === 0) return sdCircle(x, y, ax, ay, r);
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / length));
  return Math.hypot(pax - bax * h, pay - bay * h) - r;
}

const CENTER = DESIGN.size / 2;
const TICKS = [
  [CENTER, CENTER - DESIGN.tick.orbit],
  [CENTER + DESIGN.tick.orbit, CENTER],
  [CENTER, CENTER + DESIGN.tick.orbit],
  [CENTER - DESIGN.tick.orbit, CENTER],
];

/** Конец стрелки: угол 0 — вверх («12»), положительный — по часовой. */
function handEnd(hand) {
  const radians = (hand.angle * Math.PI) / 180;
  return {
    x: CENTER + hand.length * Math.sin(radians),
    y: CENTER - hand.length * Math.cos(radians),
  };
}

/**
 * Слои иконки с фона поверх. space: px — в пикселях, design — в координатах чертежа;
 * scale — масштаб чертежа (у maskable-иконки рисунок меньше).
 */
function layers(size, rounded, scale) {
  const ink = hexToRgb(PALETTE.hands);
  // Фон выходит за холст на пиксель, чтобы край не получился полупрозрачным.
  const background = {
    space: 'px',
    rgb: hexToRgb(PALETTE.background),
    distance: (x, y) =>
      sdRoundRect(
        x,
        y,
        size / 2,
        size / 2,
        size / 2 + 1,
        size / 2 + 1,
        rounded ? (DESIGN.corner * scale * size) / DESIGN.size : 0,
      ),
  };
  // Часы — слои чертежа с масштабом scale: у maskable-иконки они вписаны в безопасную зону.
  const clock = (distance) => ({ space: 'design', rgb: ink, scale, distance });
  const hand = (h) => {
    const end = handEnd(h);
    return clock((x, y) => sdCapsule(x, y, CENTER, CENTER, end.x, end.y, h.width));
  };
  return [
    background,
    { space: 'design', rgb: hexToRgb(PALETTE.face), scale, distance: (x, y) => sdCircle(x, y, CENTER, CENTER, DESIGN.face) },
    ...TICKS.map(([x, y]) => clock((px, py) => sdCircle(px, py, x, y, DESIGN.tick.radius))),
    hand(DESIGN.hour),
    hand(DESIGN.minute),
    clock((x, y) => sdCircle(x, y, CENTER, CENTER, DESIGN.hub)),
  ];
}

/**
 * Слои линии с круглыми концами: отрезки между точками и углы, скруглённые радиусами
 * из radii (0 — круглое соединение). Точки и радиусы — в координатах чертежа.
 */
function stroke(points, radii, width, rgb) {
  const unit = (from, to) => {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const length = Math.hypot(dx, dy);
    return [dx / length, dy / length];
  };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const layers = [];
  const at = (distance) => ({ space: 'design', rgb, distance });
  // Точки касания: линия заходит в угол (enter) и выходит из него (exit); на концах — сами точки.
  const enter = points.map((point) => point);
  const exit = points.map((point) => point);
  for (let i = 1; i < points.length - 1; i++) {
    const u1 = unit(points[i - 1], points[i]);
    const u2 = unit(points[i], points[i + 1]);
    const r = radii[i] ?? 0;
    if (r === 0) {
      layers.push(at((x, y) => sdCircle(x, y, points[i][0], points[i][1], width)));
      continue;
    }
    const cos = dot(u1, u2);
    const sin = Math.abs(u1[0] * u2[1] - u1[1] * u2[0]);
    // Отступ от вершины до точки касания: r·tg(θ/2) = r·sin θ / (1 + cos θ).
    const t = (r * sin) / (1 + cos);
    const a = [points[i][0] - u1[0] * t, points[i][1] - u1[1] * t];
    const b = [points[i][0] + u2[0] * t, points[i][1] + u2[1] * t];
    enter[i] = a;
    exit[i] = b;
    // Центр дуги — от точки касания вдоль нормали внутрь поворота.
    let n = [-u1[1], u1[0]];
    if (n[0] * (u2[0] - u1[0]) + n[1] * (u2[1] - u1[1]) < 0) n = [-n[0], -n[1]];
    const cx = a[0] + n[0] * r;
    const cy = a[1] + n[1] * r;
    // Дуга обрезана в точках касания: остаётся то, что дальше предыдущей точки и не дальше следующей.
    const cuts = [
      [-u1[0], -u1[1], -dot(a, u1)],
      [u2[0], u2[1], dot(b, u2)],
    ];
    layers.push(
      at((x, y) => {
        let d = Math.abs(sdCircle(x, y, cx, cy, r)) - width;
        for (const [nx, ny, c] of cuts) d = Math.max(d, nx * x + ny * y - c);
        return d;
      }),
    );
  }
  for (let i = 0; i < points.length - 1; i++) {
    const from = exit[i];
    const to = enter[i + 1];
    layers.push(at((x, y) => sdCapsule(x, y, from[0], from[1], to[0], to[1], width)));
  }
  return layers;
}

/** Клетки сетки 24×24 → координаты чертежа. */
const grid = (x, y) => [x * GRID, y * GRID];

/** Слои значка ярлыка: фон и знак, вписанный в квадрат с полями (GLYPH_FIT). */
function shortcutLayers(size, glyph) {
  const background = {
    space: 'px',
    rgb: hexToRgb(PALETTE.background),
    distance: (x, y) => sdRoundRect(x, y, size / 2, size / 2, size / 2 + 1, size / 2 + 1, (DESIGN.corner * size) / DESIGN.size),
  };
  const ink = hexToRgb(PALETTE.face);
  const fit = (list) => list.map((item) => ({ ...item, scale: 1 / GLYPH_FIT }));
  const disc = (x, y, r) => ({
    space: 'design',
    rgb: ink,
    scale: 1 / GLYPH_FIT,
    distance: (px, py) => sdCircle(px, py, x, y, r),
  });
  let sign;
  if (glyph === 'todo') {
    // Галочка — задача сделана.
    sign = stroke([grid(5.5, 12.5), grid(10, 17), grid(18.5, 8)], [], STROKE * 1.45, ink);
  } else if (glyph === 'daily') {
    // Две встречные стрелки — повтор каждый день (иконка вкладки «repeat»).
    sign = [
      ...stroke([grid(3, 12), grid(3, 6), grid(21, 6)], [0, 4, 0], STROKE, ink),
      ...stroke([grid(17, 2), grid(21, 6), grid(17, 10)], [0, 0, 0], STROKE, ink),
      ...stroke([grid(21, 12), grid(21, 18), grid(3, 18)], [0, 4, 0], STROKE, ink),
      ...stroke([grid(7, 22), grid(3, 18), grid(7, 14)], [0, 0, 0], STROKE, ink),
    ];
  } else {
    // Тележка — покупки (иконка вкладки «shopping-cart»): ручка, корзина и два колеса.
    sign = [
      ...stroke(
        [grid(2.05, 2.05), grid(4.05, 2.05), grid(7.05, 16.05), grid(20.09, 16.05), grid(22.09, 7.05), grid(5.12, 7.05)],
        [0, 0, 2, 2, 0, 0],
        STROKE,
        ink,
      ),
      disc(...grid(8, 21), STROKE * 2),
      disc(...grid(19, 21), STROKE * 2),
    ];
  }
  return [background, ...fit(sign)];
}

/** Растеризует слои: покрытие по знаковому расстоянию со сглаживанием в один пиксель, композиция «поверх». */
function render(size, stack) {
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let alpha = 0;
      let red = 0;
      let green = 0;
      let blue = 0;
      for (const layer of stack) {
        let coverage = 0;
        const unit = (DESIGN.size * (layer.scale ?? 1)) / size; // единиц чертежа на пиксель
        const softness = layer.space === 'px' ? 1 : unit;
        for (let j = 0; j < SAMPLES; j++) {
          for (let i = 0; i < SAMPLES; i++) {
            const px = x + (i + 0.5) / SAMPLES;
            const py = y + (j + 0.5) / SAMPLES;
            const d =
              layer.space === 'px'
                ? layer.distance(px, py)
                : layer.distance(CENTER + (px - size / 2) * unit, CENTER + (py - size / 2) * unit);
            coverage += Math.max(0, Math.min(1, 0.5 - d / softness));
          }
        }
        const a = coverage / (SAMPLES * SAMPLES);
        if (a === 0) continue;
        const under = alpha * (1 - a);
        const total = a + under;
        red = (layer.rgb[0] * a + red * under) / total;
        green = (layer.rgb[1] * a + green * under) / total;
        blue = (layer.rgb[2] * a + blue * under) / total;
        alpha = total;
      }
      const o = (y * size + x) * 4;
      rgba[o] = Math.round(red);
      rgba[o + 1] = Math.round(green);
      rgba[o + 2] = Math.round(blue);
      rgba[o + 3] = Math.round(alpha * 255);
    }
  }
  return rgba;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** Кодирует RGBA-буфер в PNG: 8 бит на канал, строки без фильтрации. */
function encodePng(size, rgba) {
  const rowLength = size * 4 + 1;
  const raw = Buffer.alloc(rowLength * size);
  for (let y = 0; y < size; y++) {
    raw[y * rowLength] = 0; // фильтр «нет»
    rgba.copy(raw, y * rowLength + 1, y * size * 4, (y + 1) * size * 4);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // глубина
  header[9] = 6; // цвет RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Тот же чертёж в SVG — для вкладки браузера и как читаемый исходник иконки. */
function svg() {
  const hand = (h) => {
    const end = handEnd(h);
    return `  <line x1="${CENTER}" y1="${CENTER}" x2="${end.x.toFixed(1)}" y2="${end.y.toFixed(1)}" stroke="${PALETTE.hands}" stroke-width="${h.width * 2}" stroke-linecap="round"/>`;
  };
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${DESIGN.size} ${DESIGN.size}">`,
    `  <rect width="${DESIGN.size}" height="${DESIGN.size}" rx="${DESIGN.corner}" fill="${PALETTE.background}"/>`,
    `  <circle cx="${CENTER}" cy="${CENTER}" r="${DESIGN.face}" fill="${PALETTE.face}"/>`,
    ...TICKS.map(([x, y]) => `  <circle cx="${x}" cy="${y}" r="${DESIGN.tick.radius}" fill="${PALETTE.hands}"/>`),
    hand(DESIGN.hour),
    hand(DESIGN.minute),
    `  <circle cx="${CENTER}" cy="${CENTER}" r="${DESIGN.hub}" fill="${PALETTE.hands}"/>`,
    '</svg>',
    '',
  ].join('\n');
}

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const icon of ICONS) {
  const png = encodePng(icon.size, render(icon.size, layers(icon.size, icon.rounded, icon.scale)));
  fs.writeFileSync(path.join(OUT_DIR, icon.file), png);
  console.log(`${icon.file}: ${icon.size}×${icon.size}, ${png.length} байт`);
}
for (const shortcut of SHORTCUTS) {
  const png = encodePng(shortcut.size, render(shortcut.size, shortcutLayers(shortcut.size, shortcut.glyph)));
  fs.writeFileSync(path.join(OUT_DIR, shortcut.file), png);
  console.log(`${shortcut.file}: ${shortcut.size}×${shortcut.size}, ${png.length} байт`);
}
fs.writeFileSync(path.join(OUT_DIR, 'icon.svg'), svg());
console.log(`icon.svg: чертёж ${DESIGN.size}×${DESIGN.size}`);
