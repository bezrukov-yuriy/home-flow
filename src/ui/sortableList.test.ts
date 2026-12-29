import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TodoItem } from '../domain/todo';
import { createSortableList, DRAG_THRESHOLD_PX } from './sortableList';

function makeItem(title: string): TodoItem {
  return {
    check: false,
    title,
    dateStart: new Date(2026, 11, 15, 12).toISOString(),
    dateEnd: '',
  };
}

/** Создаёт список из li с кнопкой-рукояткой внутри. */
function makeList(items: TodoItem[]): HTMLUListElement {
  const list = document.createElement('ul');
  list.id = 'sortable-list';
  for (const item of items) {
    const li = document.createElement('li');
    li.className = 'todo';
    const handle = document.createElement('button');
    handle.className = 'todo-drag';
    handle.setAttribute('aria-label', 'Переместить задачу');
    handle.type = 'button';
    const title = document.createElement('span');
    title.className = 'todo-title';
    title.textContent = item.title;
    li.append(handle, title);
    list.append(li);
  }
  document.body.append(list);
  return list;
}

function pointerDown(list: HTMLElement, handleIndex: number, clientY: number, button = 0): void {
  const handles = list.querySelectorAll<HTMLElement>('.todo-drag');
  const handle = handles[handleIndex];
  if (handle === null || handle === undefined) {
    throw new Error(`handle #${handleIndex} not found`);
  }
  handle.dispatchEvent(
    new PointerEvent('pointerdown', { clientY, button, bubbles: true, cancelable: true, pointerId: 1 }),
  );
}

function pointerMove(list: HTMLElement, clientY: number): void {
  list.dispatchEvent(
    new PointerEvent('pointermove', { clientY, bubbles: true, cancelable: true, pointerId: 1 }),
  );
}

function pointerUp(list: HTMLElement): void {
  list.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 1 }));
}

function pointercancel(list: HTMLElement): void {
  list.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, cancelable: true, pointerId: 1 }));
}

describe('createSortableList', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('DRAG_THRESHOLD_PX is 4', () => {
    expect(DRAG_THRESHOLD_PX).toBe(4);
  });

  it('moves down to the very end: onDrop(item0, null)', () => {
    const a = makeItem('A');
    const b = makeItem('B');
    const c = makeItem('C');
    const list = makeList([a, b, c]);

    for (let i = 0; i < 3; i++) {
      const row = list.children[i];
      if (row instanceof Element) {
        vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, i * 40, 100, 40));
      }
    }

    const onDrop = vi.fn<(item: TodoItem, before: TodoItem | null) => void>();
    createSortableList<TodoItem>(list, {
      rowSelector: '.todo',
      handleSelector: '.todo-drag',
      itemFor: (row) => {
        const index = [...list.children].indexOf(row);
        return [a, b, c][index] ?? null;
      },
      onDrop,
    });

    // Тянем первую строку в самый конец: clientY = 150.
    // delta = 150-20 = 130. center = 20+130 = 150.
    // j=1: j>0 и 150>60 → target=max(0,1)=1. j=2: j>0 и 150>100 → target=max(1,2)=2.
    pointerDown(list, 0, 20);
    pointerMove(list, 150);
    pointerUp(list);

    expect(onDrop).toHaveBeenCalledWith(a, null);
  });

  it('onDrop is called while the visual shifts are still in place, and they are cleared afterwards', () => {
    const a = makeItem('A');
    const b = makeItem('B');
    const c = makeItem('C');
    const list = makeList([a, b, c]);
    for (let i = 0; i < 3; i++) {
      const row = list.children[i];
      if (row instanceof HTMLElement) {
        vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, i * 40, 100, 40));
      }
    }
    // Сдвиги строк в момент onDrop: перерисовка списка (ui/todoView.ts) должна видеть строки
    // там, куда их поставил пользователь, — иначе поставленная строка едет туда второй раз.
    const shiftsAtDrop: string[] = [];
    const onDrop = vi.fn<(item: TodoItem, before: TodoItem | null) => void>(() => {
      shiftsAtDrop.push(...[...list.children].map((row) => (row instanceof HTMLElement ? row.style.transform : '')));
    });
    createSortableList<TodoItem>(list, {
      rowSelector: '.todo',
      handleSelector: '.todo-drag',
      itemFor: (row) => {
        const index = [...list.children].indexOf(row);
        return [a, b, c][index] ?? null;
      },
      onDrop,
    });

    pointerDown(list, 0, 20);
    pointerMove(list, 150);
    pointerUp(list);

    // Тащимая строка — на 130 px ниже, остальные сдвинуты на её высоту вверх; список ещё в режиме перетаскивания.
    expect(shiftsAtDrop).toEqual(['translateY(130px)', 'translateY(-40px)', 'translateY(-40px)']);
    expect(onDrop).toHaveBeenCalledWith(a, null);
    // После onDrop сдвиги очищены.
    expect([...list.children].map((row) => (row instanceof HTMLElement ? row.style.transform : ''))).toEqual(['', '', '']);
    expect(list.classList.contains('sortable-active')).toBe(false);
    expect(list.querySelector('.sortable-dragging')).toBeNull();
  });

  it('moves up through one row: onDrop(item2, item0)', () => {
    const a = makeItem('A');
    const b = makeItem('B');
    const c = makeItem('C');
    const list = makeList([a, b, c]);

    for (let i = 0; i < 3; i++) {
      const row = list.children[i];
      if (row instanceof Element) {
        vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, i * 40, 100, 40));
      }
    }

    const onDrop = vi.fn<(item: TodoItem, before: TodoItem | null) => void>();
    createSortableList<TodoItem>(list, {
      rowSelector: '.todo',
      handleSelector: '.todo-drag',
      itemFor: (row) => {
        const index = [...list.children].indexOf(row);
        return [a, b, c][index] ?? null;
      },
      onDrop,
    });

    // clientY = 10: delta = 10-100 = -90. center = 100-90 = 10.
    // j=0: j<2 и 10<20 → target=min(2,0)=0. j=1: j<2 и 10<60 → target=min(0,1)=0.
    pointerDown(list, 2, 100);
    pointerMove(list, 10);
    pointerUp(list);

    expect(onDrop).toHaveBeenCalledWith(c, a);
  });

  it('movement below threshold does not call onDrop', () => {
    const a = makeItem('A');
    const b = makeItem('B');
    const list = makeList([a, b]);

    for (let i = 0; i < 2; i++) {
      const row = list.children[i];
      if (row instanceof Element) {
        vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, i * 40, 100, 40));
      }
    }

    const onDrop = vi.fn<(item: TodoItem, before: TodoItem | null) => void>();
    createSortableList<TodoItem>(list, {
      rowSelector: '.todo',
      handleSelector: '.todo-drag',
      itemFor: (row) => {
        const index = [...list.children].indexOf(row);
        return [a, b][index] ?? null;
      },
      onDrop,
    });

    pointerDown(list, 0, 20);
    pointerMove(list, 23); // delta=3, below DRAG_THRESHOLD_PX=4
    pointerUp(list);

    expect(onDrop).not.toHaveBeenCalled();
    const firstRow = list.children[0] as HTMLLIElement;
    expect(firstRow.classList.contains('sortable-dragging')).toBe(false);
    expect(firstRow.style.transform).toBe('');
  });

  it('pointercancel clears without calling onDrop', () => {
    const a = makeItem('A');
    const b = makeItem('B');
    const list = makeList([a, b]);

    for (let i = 0; i < 2; i++) {
      const row = list.children[i];
      if (row instanceof Element) {
        vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, i * 40, 100, 40));
      }
    }

    const onDrop = vi.fn<(item: TodoItem, before: TodoItem | null) => void>();
    createSortableList<TodoItem>(list, {
      rowSelector: '.todo',
      handleSelector: '.todo-drag',
      itemFor: (row) => {
        const index = [...list.children].indexOf(row);
        return [a, b][index] ?? null;
      },
      onDrop,
    });

    pointerDown(list, 0, 20);
    pointerMove(list, 100); // moved=true
    pointercancel(list);

    expect(onDrop).not.toHaveBeenCalled();
    const firstRow = list.children[0] as HTMLLIElement;
    expect(firstRow.classList.contains('sortable-dragging')).toBe(false);
    expect(firstRow.style.transform).toBe('');
  });

  it('click on handle after drag is suppressed', () => {
    const a = makeItem('A');
    const b = makeItem('B');
    const list = makeList([a, b]);

    for (let i = 0; i < 2; i++) {
      const row = list.children[i];
      if (row instanceof Element) {
        vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, i * 40, 100, 40));
      }
    }

    const clickListener = vi.fn();
    list.addEventListener('click', clickListener);

    createSortableList<TodoItem>(list, {
      rowSelector: '.todo',
      handleSelector: '.todo-drag',
      itemFor: (row) => {
        const index = [...list.children].indexOf(row);
        return [a, b][index] ?? null;
      },
      onDrop: () => undefined,
    });

    pointerDown(list, 0, 20);
    pointerMove(list, 100);
    pointerUp(list);

    // Клик по рукоятке после перетаскивания не должен дойти до слушателя click.
    const handles = list.querySelectorAll<HTMLElement>('.todo-drag');
    const handle = handles[0];
    if (handle === null || handle === undefined) {
      throw new Error('handle not found');
    }
    handle.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(clickListener).not.toHaveBeenCalled();
  });

  it('normal click without drag reaches the click listener', () => {
    const a = makeItem('A');
    const b = makeItem('B');
    const list = makeList([a, b]);

    for (let i = 0; i < 2; i++) {
      const row = list.children[i];
      if (row instanceof Element) {
        vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, i * 40, 100, 40));
      }
    }

    const clickListener = vi.fn();
    list.addEventListener('click', clickListener);

    createSortableList<TodoItem>(list, {
      rowSelector: '.todo',
      handleSelector: '.todo-drag',
      itemFor: (row) => {
        const index = [...list.children].indexOf(row);
        return [a, b][index] ?? null;
      },
      onDrop: () => undefined,
    });

    // Обычный клик без перетаскивания.
    const handles = list.querySelectorAll<HTMLElement>('.todo-drag');
    const handle = handles[0];
    if (handle === null || handle === undefined) {
      throw new Error('handle not found');
    }
    handle.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(clickListener).toHaveBeenCalledTimes(1);
  });

  it('pressing outside the handle does not start drag', () => {
    const a = makeItem('A');
    const list = makeList([a]);

    const firstRow = list.children[0];
    if (firstRow instanceof Element) {
      vi.spyOn(firstRow, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 40));
    }

    const onDrop = vi.fn<(item: TodoItem, before: TodoItem | null) => void>();
    createSortableList<TodoItem>(list, {
      rowSelector: '.todo',
      handleSelector: '.todo-drag',
      itemFor: (row) => {
        const index = [...list.children].indexOf(row);
        return [a][index] ?? null;
      },
      onDrop,
    });

    // Кликаем на title, не на handle.
    const title = list.querySelector('.todo-title');
    if (title === null) {
      throw new Error('title not found');
    }
    title.dispatchEvent(
      new PointerEvent('pointerdown', { clientY: 20, button: 0, bubbles: true, cancelable: true, pointerId: 1 }),
    );
    pointerMove(list, 100);
    pointerUp(list);

    expect(onDrop).not.toHaveBeenCalled();
  });

  it('ArrowUp on second handle: onDrop(item1, item0)', () => {
    const a = makeItem('A');
    const b = makeItem('B');
    const c = makeItem('C');
    const list = makeList([a, b, c]);

    const onDrop = vi.fn<(item: TodoItem, before: TodoItem | null) => void>();
    createSortableList<TodoItem>(list, {
      rowSelector: '.todo',
      handleSelector: '.todo-drag',
      itemFor: (row) => {
        const index = [...list.children].indexOf(row);
        return [a, b, c][index] ?? null;
      },
      onDrop,
    });

    const handles = list.querySelectorAll<HTMLElement>('.todo-drag');
    const handle1 = handles[1];
    if (handle1 === null || handle1 === undefined) {
      throw new Error('handle #1 not found');
    }
    handle1.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));

    expect(onDrop).toHaveBeenCalledWith(b, a);
  });

  it('ArrowDown on second handle of three: onDrop(item1, null)', () => {
    const a = makeItem('A');
    const b = makeItem('B');
    const c = makeItem('C');
    const list = makeList([a, b, c]);

    const onDrop = vi.fn<(item: TodoItem, before: TodoItem | null) => void>();
    createSortableList<TodoItem>(list, {
      rowSelector: '.todo',
      handleSelector: '.todo-drag',
      itemFor: (row) => {
        const index = [...list.children].indexOf(row);
        return [a, b, c][index] ?? null;
      },
      onDrop,
    });

    const handles = list.querySelectorAll<HTMLElement>('.todo-drag');
    const handle1 = handles[1];
    if (handle1 === null || handle1 === undefined) {
      throw new Error('handle #1 not found');
    }
    handle1.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));

    // index=1, index+1=2 < 3 → да, index+2=3 → undefined → before=null.
    expect(onDrop).toHaveBeenCalledWith(b, null);
  });

  it('ArrowUp on first handle does nothing', () => {
    const a = makeItem('A');
    const b = makeItem('B');
    const list = makeList([a, b]);

    const onDrop = vi.fn<(item: TodoItem, before: TodoItem | null) => void>();
    createSortableList<TodoItem>(list, {
      rowSelector: '.todo',
      handleSelector: '.todo-drag',
      itemFor: (row) => {
        const index = [...list.children].indexOf(row);
        return [a, b][index] ?? null;
      },
      onDrop,
    });

    const handles = list.querySelectorAll<HTMLElement>('.todo-drag');
    const handle0 = handles[0];
    if (handle0 === null || handle0 === undefined) {
      throw new Error('handle #0 not found');
    }
    handle0.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));

    expect(onDrop).not.toHaveBeenCalled();
  });

  it('ArrowDown on last handle does nothing', () => {
    const a = makeItem('A');
    const b = makeItem('B');
    const list = makeList([a, b]);

    const onDrop = vi.fn<(item: TodoItem, before: TodoItem | null) => void>();
    createSortableList<TodoItem>(list, {
      rowSelector: '.todo',
      handleSelector: '.todo-drag',
      itemFor: (row) => {
        const index = [...list.children].indexOf(row);
        return [a, b][index] ?? null;
      },
      onDrop,
    });

    const handles = list.querySelectorAll<HTMLElement>('.todo-drag');
    const handle1 = handles[1];
    if (handle1 === null || handle1 === undefined) {
      throw new Error('handle #1 not found');
    }
    handle1.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));

    expect(onDrop).not.toHaveBeenCalled();
  });
});
