/**
 * Контроллер перетаскивания строк списка за рукоятку (pointer-события) и клавишами ↑ ↓.
 *
 * Слушатели вешаются один раз на элемент списка и живут до конца страницы.
 * Перетаскиваемая строка — та, в которой есть рукоятка (handleSelector) и которую опознал itemFor;
 * остальные строки (например, выполненные задачи) не переставляются и не сдвигаются.
 *
 * Пока идёт перетаскивание, тащимая строка следует за указателем (transform), остальные плавно
 * сдвигаются на её высоту. После отпускания onDrop вызывается, пока визуальные сдвиги на местах:
 * перерисовка списка (ui/todoView.ts) видит строки там, куда их поставил пользователь, и не везёт
 * их туда второй раз — доезжает только остаток до границы строки; затем сдвиги очищаются.
 * Позиции строк снимаются один раз — при нажатии; прокрутка страницы во время перетаскивания учитывается через scrollY.
 * Клик, который браузер отправляет после перетаскивания, поглощается: отметку он не переключает.
 */

/** Порог, после которого нажатие на рукоятку считается перетаскиванием (пиксели). */
export const DRAG_THRESHOLD_PX = 4;

/** Опции контроллера перетаскивания. */
export interface SortableListOptions<T> {
  /** Селектор строки (например '.todo'). */
  readonly rowSelector: string;
  /** Селектор рукоятки внутри строки (например '.todo-drag'); строка без рукоятки не перетаскивается. */
  readonly handleSelector: string;
  /** Элемент данных строки или null, если строка не опознана. */
  readonly itemFor: (row: HTMLElement) => T | null;
  /** Перетащили: `item` ставится перед `before`, `null` — после последней перетаскиваемой. */
  readonly onDrop: (item: T, before: T | null) => void;
}

/** Состояние активного перетаскивания. */
interface DragState<T> {
  readonly item: T;
  readonly row: HTMLElement;
  readonly rows: readonly HTMLElement[];
  readonly index: number;
  /** Середины перетаскиваемых строк по вертикали — на момент нажатия. */
  readonly mids: readonly number[];
  readonly height: number;
  readonly startY: number;
  readonly startScrollY: number;
  readonly pointerId: number | undefined;
  target: number;
  moved: boolean;
}

/** Создаёт контроллер перетаскивания для списка. */
export function createSortableList<T>(list: HTMLElement, options: SortableListOptions<T>): void {
  const { rowSelector, handleSelector, itemFor, onDrop } = options;
  let state: DragState<T> | null = null;
  /** Перетаскивание закончено: следующий клик по списку — его собственный, его нужно поглотить. */
  let suppressClick = false;

  /** Перетаскиваемые строки списка в порядке следования. */
  function draggableRows(): HTMLElement[] {
    const rows: HTMLElement[] = [];
    for (const row of list.querySelectorAll<HTMLElement>(rowSelector)) {
      if (row.querySelector(handleSelector) !== null && itemFor(row) !== null) {
        rows.push(row);
      }
    }
    return rows;
  }

  /** Очищает визуальные сдвиги; состояние сбрасывается. */
  function clear(): void {
    if (state === null) {
      return;
    }
    for (const row of state.rows) {
      row.style.transform = '';
    }
    state.row.classList.remove('sortable-dragging');
    list.classList.remove('sortable-active');
    state = null;
  }

  function onPointerDown(event: PointerEvent): void {
    suppressClick = false;
    if (event.button !== 0) {
      return;
    }
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const handle = target.closest<HTMLElement>(handleSelector);
    if (handle === null || !list.contains(handle)) {
      return;
    }
    const row = handle.closest<HTMLElement>(rowSelector);
    if (row === null || !list.contains(row)) {
      return;
    }
    const item = itemFor(row);
    if (item === null) {
      return;
    }
    event.preventDefault();
    const rows = draggableRows();
    const index = rows.indexOf(row);
    const mids = rows.map((candidate) => {
      const rect = candidate.getBoundingClientRect();
      return rect.top + rect.height / 2;
    });
    const height = row.getBoundingClientRect().height;
    state = {
      item,
      row,
      rows,
      index,
      mids,
      height,
      startY: event.clientY,
      startScrollY: window.scrollY,
      pointerId: event.pointerId,
      target: index,
      moved: false,
    };
    list.classList.add('sortable-active');
    try {
      // Указатель захватывается рукояткой: события продолжают приходить, даже когда он ушёл с неё.
      handle.setPointerCapture(event.pointerId);
    }
    catch {
      // Не поддерживается (например, в тестовой среде): события слушает сам список.
    }
  }

  function onPointerMove(event: PointerEvent): void {
    if (state === null || event.pointerId !== state.pointerId) {
      // Обе могут быть undefined — это один и тот же указатель.
      return;
    }
    const { index, mids, rows, height } = state;
    const startMid = mids[index];
    if (startMid === undefined) {
      return;
    }
    // Прокрутка во время перетаскивания: позиции строк сняты до неё.
    const delta = event.clientY - state.startY + (window.scrollY - state.startScrollY);
    if (!state.moved && Math.abs(delta) < DRAG_THRESHOLD_PX) {
      return;
    }
    state.moved = true;
    state.row.classList.add('sortable-dragging');
    state.row.style.transform = `translateY(${delta}px)`;

    // Середина тащимой строки против середин остальных: до какой строки она доехала.
    const center = startMid + delta;
    let target = index;
    for (let j = 0; j < rows.length; j++) {
      if (j === index) {
        continue;
      }
      const mid = mids[j];
      if (mid === undefined) {
        continue;
      }
      if (j < index && center < mid) {
        target = Math.min(target, j);
      }
      else if (j > index && center > mid) {
        target = Math.max(target, j);
      }
    }
    state.target = target;

    // Строки между исходным и новым местом сдвигаются на высоту тащимой, остальные стоят.
    for (let j = 0; j < rows.length; j++) {
      const candidate = rows[j];
      if (j === index || candidate === undefined) {
        continue;
      }
      const offset = j < index ? (j >= target ? height : 0) : (j <= target ? -height : 0);
      if (offset === 0) {
        candidate.style.removeProperty('transform');
      }
      else {
        candidate.style.transform = `translateY(${offset}px)`;
      }
    }
  }

  function onPointerUp(): void {
    if (state === null) {
      return;
    }
    const { item, rows, index, target, moved } = state;
    suppressClick = moved;
    if (!moved || target === index) {
      clear();
      return;
    }
    // Вверх — перед строкой нового места; вниз — после неё, то есть перед следующей строкой.
    let before: T | null = null;
    const anchor = target < index ? (rows[target] ?? null) : (rows[target + 1] ?? null);
    if (anchor !== null) {
      before = itemFor(anchor);
    }
    // Пока сдвиги на местах: перерисовка списка не поведёт поставленную строку туда второй раз.
    onDrop(item, before);
    clear();
  }

  function onClick(event: MouseEvent): void {
    if (!suppressClick) {
      return;
    }
    // Клик после перетаскивания — его собственный: до слушателей списка он не доходит.
    suppressClick = false;
    event.stopPropagation();
    event.preventDefault();
  }

  function onKeyDown(event: KeyboardEvent): void {
    const target = event.target;
    if (!(target instanceof Element) || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) {
      return;
    }
    const handle = target.closest<HTMLElement>(handleSelector);
    if (handle === null || !list.contains(handle)) {
      return;
    }
    const row = handle.closest<HTMLElement>(rowSelector);
    if (row === null) {
      return;
    }
    const rows = draggableRows();
    const index = rows.indexOf(row);
    const item = itemFor(row);
    if (index === -1 || item === null) {
      return;
    }
    event.preventDefault();
    if (event.key === 'ArrowUp') {
      if (index > 0) {
        const anchor = rows[index - 1];
        if (anchor !== undefined) {
          onDrop(item, itemFor(anchor));
        }
      }
      return;
    }
    // Вниз: встать после следующей строки — перед той, что за ней; за последней — в самый конец.
    if (index + 1 >= rows.length) {
      return;
    }
    const anchor = rows[index + 2];
    onDrop(item, anchor === undefined ? null : itemFor(anchor));
  }

  list.addEventListener('pointerdown', onPointerDown);
  list.addEventListener('pointermove', onPointerMove);
  list.addEventListener('pointerup', onPointerUp);
  list.addEventListener('pointercancel', clear);
  list.addEventListener('lostpointercapture', clear);
  list.addEventListener('click', onClick, true);
  list.addEventListener('keydown', onKeyDown);
}
