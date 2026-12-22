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
  background: '#1a1a2e', // --color-bg
  face: '#53d8fb', // --color-accent
  hands: '#16213e', // --color-surface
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

function sdCircle(x, y, cx, cy, r) {
  return Math.hypot(x - cx, y - cy) - r;
}

/** Знаковое расстояние до отрезка с круглыми концами. */
function sdCapsule(x, y, ax, ay, bx, by, r) {
  const pax = x - ax;
  const pay = y - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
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

/** Слои иконки с фона поверх. space: px — в пикселях, design — в координатах чертежа. */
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
  const circle = (cx, cy, r) => ({ space: 'design', rgb: ink, distance: (x, y) => sdCircle(x, y, cx, cy, r) });
  const hand = (h) => {
    const end = handEnd(h);
    return {
      space: 'design',
      rgb: ink,
      distance: (x, y) => sdCapsule(x, y, CENTER, CENTER, end.x, end.y, h.width),
    };
  };
  return [
    background,
    { space: 'design', rgb: hexToRgb(PALETTE.face), distance: (x, y) => sdCircle(x, y, CENTER, CENTER, DESIGN.face) },
    ...TICKS.map(([x, y]) => circle(x, y, DESIGN.tick.radius)),
    hand(DESIGN.hour),
    hand(DESIGN.minute),
    circle(CENTER, CENTER, DESIGN.hub),
  ];
}

/** Растеризует слои: покрытие по знаковому расстоянию со сглаживанием в один пиксель, композиция «поверх». */
function render(size, rounded, scale) {
  const stack = layers(size, rounded, scale);
  const unit = (DESIGN.size * scale) / size; // единиц чертежа на пиксель
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let alpha = 0;
      let red = 0;
      let green = 0;
      let blue = 0;
      for (const layer of stack) {
        let coverage = 0;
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
  const png = encodePng(icon.size, render(icon.size, icon.rounded, icon.scale));
  fs.writeFileSync(path.join(OUT_DIR, icon.file), png);
  console.log(`${icon.file}: ${icon.size}×${icon.size}, ${png.length} байт`);
}
fs.writeFileSync(path.join(OUT_DIR, 'icon.svg'), svg());
console.log(`icon.svg: чертёж ${DESIGN.size}×${DESIGN.size}`);
