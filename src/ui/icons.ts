/**
 * Иконки интерфейса — набор lucide за тонкой обёрткой.
 *
 * Представления строят иконку через createIcon: SVG собирается из данных иконки
 * (пары «тег, атрибуты») средствами createElementNS — без innerHTML. Статическая разметка
 * plan.html содержит заглушки `<i data-lucide="…">`; их один раз заменяет mountIcons.
 *
 * Иконка всегда скрыта от программ чтения с экраном (aria-hidden): доступное имя
 * остаётся на кнопке (aria-label или текст). Цвет — currentColor: иконка наследует цвет кнопки.
 * Библиотеку можно заменить, не трогая представления: меняется только этот модуль.
 */
import {
  Check,
  ChevronDown,
  Clock,
  Cloud,
  Download,
  Eye,
  EyeOff,
  GripVertical,
  History,
  ListTodo,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Repeat,
  RotateCw,
  ShoppingCart,
  SlidersHorizontal,
  Square,
  SquareCheck,
  Trash,
  TriangleExclamationPoint,
  Upload,
  User,
  X,
} from 'lucide';

/** Данные иконки lucide: пары «тег элемента SVG, его атрибуты». */
type IconNode = readonly (readonly [tag: string, attrs: Record<string, string | number | undefined>])[];

/**
 * Все иконки интерфейса по имени (kebab-case, как в `data-lucide`).
 * Имена — документированные имена lucide; в v1 часть старых имён переименована
 * (например, `alert-triangle` → `triangle-exclamation-point`).
 */
const ICONS = {
  'check': Check,
  'chevron-down': ChevronDown,
  'clock': Clock,
  'cloud': Cloud,
  'download': Download,
  'eye': Eye,
  'eye-off': EyeOff,
  'grip-vertical': GripVertical,
  'history': History,
  'list-todo': ListTodo,
  'log-in': LogIn,
  'log-out': LogOut,
  'pencil': Pencil,
  'plus': Plus,
  'refresh-cw': RefreshCw,
  'repeat': Repeat,
  'rotate-cw': RotateCw,
  'shopping-cart': ShoppingCart,
  'sliders-horizontal': SlidersHorizontal,
  'square': Square,
  'square-check': SquareCheck,
  'trash': Trash,
  'triangle-exclamation-point': TriangleExclamationPoint,
  'upload': Upload,
  'user': User,
  'x': X,
} satisfies Record<string, IconNode>;

/** Имя иконки интерфейса. */
export type IconName = keyof typeof ICONS;

/** Атрибут `data-lucide` заглушки в статической разметке. */
const NAME_ATTRIBUTE = 'data-lucide';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/** True, если текст — имя известной иконки. */
function isIconName(name: string): name is IconName {
  return Object.hasOwn(ICONS, name);
}

/** Документ, в котором живёт узел; сам документ отвечает собой. */
function ownerDocument(root: ParentNode): Document {
  // У документа ownerDocument — null: тогда годится сам текущий документ.
  return root.ownerDocument ?? document;
}

/**
 * Создаёт элемент `<svg>` с иконкой в документе doc.
 * Размер задаёт CSS (класс `icon`), цвет — currentColor.
 */
export function createIcon(doc: Document, name: IconName): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NAMESPACE, 'svg');
  svg.setAttribute('class', 'icon');
  // Имя иконки — в data-icon: по нему иконку узнают стили и тесты.
  svg.setAttribute('data-icon', name);
  svg.setAttribute('width', '24');
  svg.setAttribute('height', '24');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const [tag, attrs] of ICONS[name]) {
    const child = doc.createElementNS(SVG_NAMESPACE, tag);
    for (const [attribute, value] of Object.entries(attrs)) {
      if (value !== undefined) {
        child.setAttribute(attribute, String(value));
      }
    }
    svg.append(child);
  }
  return svg;
}

/**
 * Заменяет внутри root заглушки `<i data-lucide="…">` иконками; класс заглушки
 * переходит иконке. Заглушка с неизвестным именем остаётся на месте.
 * Возвращает число заменённых заглушек.
 */
export function mountIcons(root: ParentNode): number {
  const doc = ownerDocument(root);
  let mounted = 0;
  for (const placeholder of root.querySelectorAll<HTMLElement>(`i[${NAME_ATTRIBUTE}]`)) {
    const name = placeholder.getAttribute(NAME_ATTRIBUTE);
    if (name === null || !isIconName(name)) {
      continue;
    }
    const svg = createIcon(doc, name);
    const extraClass = placeholder.getAttribute('class');
    if (extraClass !== null) {
      svg.setAttribute('class', `icon ${extraClass}`);
    }
    placeholder.replaceWith(svg);
    mounted += 1;
  }
  return mounted;
}
