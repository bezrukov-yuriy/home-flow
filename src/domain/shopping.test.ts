import { describe, expect, it } from 'vitest';
import type { ShoppingEntry, ShoppingGroup, ShoppingItem, ShoppingSection } from './shopping';
import {
  compareShoppingNames,
  formatCount,
  groupShopping,
  keepShoppingChecks,
  namePrefix,
  parseShopping,
  parseStoredShopping,
  removeShoppingLine,
  replaceShoppingLine,
  sectionShopping,
  serializeShopping,
  setAllShoppingChecks,
  shoppingText,
  SHOPPING_FORMAT_MESSAGE,
  SHOPPING_NAME_MESSAGE,
  sortShopping,
  uncheckedShoppingText,
  updateShoppingItem,
} from './shopping';

const USER_EXAMPLE = [
  'огурцы - 1 кг',
  'помидоры маленькие - 1 шт',
  'помидоры большие - 1 кг',
  'хлеб - 1 шт',
  'молоко - 5л',
  'макароны паутинка - 1 упаковка',
  'бананы - 1 кг',
  'яйца - 1 упаковка',
].join('\n');

function makeItem(overrides: Partial<ShoppingItem> = {}): ShoppingItem {
  return { name: 'Огурцы', count: 1, unit: 'кг', check: false, ...overrides };
}

/** Продукты разбора в виде [name, count, unit, check]. */
function rows(text: string): (string | number | boolean)[][] {
  return parseShopping(text).entries.map((entry) => [entry.name, entry.count, entry.unit, entry.check]);
}

describe('parseShopping', () => {
  it('reads the user example: names with spaces, units after a space and glued to the number', () => {
    expect(rows(USER_EXAMPLE)).toEqual([
      ['огурцы', 1, 'кг', false],
      ['помидоры маленькие', 1, 'шт', false],
      ['помидоры большие', 1, 'кг', false],
      ['хлеб', 1, 'шт', false],
      ['молоко', 5, 'л', false],
      ['макароны паутинка', 1, 'упаковка', false],
      ['бананы', 1, 'кг', false],
      ['яйца', 1, 'упаковка', false],
    ]);
  });

  it('numbers: integers, decimals with a dot or a comma, zero', () => {
    expect(rows('сахар - 0,5 кг\nмасло - 1.5 л\nсоль - 0 шт\nяйца - 10')).toEqual([
      ['сахар', 0.5, 'кг', false],
      ['масло', 1.5, 'л', false],
      ['соль', 0, 'шт', false],
      ['яйца', 10, '', false],
    ]);
  });

  it('spaces around the dash and the number are optional', () => {
    expect(rows('хлеб-1шт\nогурцы  -  2  кг  \nмолоко- 3 л')).toEqual([
      ['хлеб', 1, 'шт', false],
      ['огурцы', 2, 'кг', false],
      ['молоко', 3, 'л', false],
    ]);
  });

  it('a name may contain a dash: the split is at the last dash followed by a number', () => {
    expect(rows('Кофе 3-в-1 - 2 шт\nМолоко 3-5% - 1 л')).toEqual([
      ['Кофе 3-в-1', 2, 'шт', false],
      ['Молоко 3-5%', 1, 'л', false],
    ]);
  });

  it('skips blank lines, accepts CRLF, and numbers lines as they are in the text', () => {
    const result = parseShopping('\r\nогурцы - 1 кг\r\n   \r\nхлеб - 1 шт\r\n');

    expect(result.issues).toEqual([]);
    expect(result.entries.map((entry) => [entry.id, entry.line, entry.name])).toEqual([
      ['line-2', 2, 'огурцы'],
      ['line-4', 4, 'хлеб'],
    ]);
  });

  it('a line without a dash and a number is reported with the format message and its own number', () => {
    const result = parseShopping('огурцы - 1 кг\nогурцы 1 кг\nмолоко топлёное');

    expect(result.entries.length).toBe(1);
    expect(result.issues).toEqual([
      { line: 2, text: 'огурцы 1 кг', message: SHOPPING_FORMAT_MESSAGE },
      { line: 3, text: 'молоко топлёное', message: SHOPPING_FORMAT_MESSAGE },
    ]);
  });

  it('a line without a name is reported separately; a dash left in the name is a format error; issues keep the line as typed', () => {
    const result = parseShopping('огурцы - 1 кг\n   - 1 кг\n-- 2 кг');

    expect(result.issues).toEqual([
      { line: 2, text: '   - 1 кг', message: SHOPPING_NAME_MESSAGE },
      { line: 3, text: '-- 2 кг', message: SHOPPING_FORMAT_MESSAGE },
    ]);
  });

  it('a negative or a text amount does not parse as a product', () => {
    const result = parseShopping('огурцы - -1 кг\nхлеб - много');

    expect(result.entries).toEqual([]);
    expect(result.issues.map((issue) => issue.line)).toEqual([1, 2]);
    expect(result.issues.map((issue) => issue.message)).toEqual([SHOPPING_FORMAT_MESSAGE, SHOPPING_FORMAT_MESSAGE]);
  });

  it('empty text gives no products and no issues', () => {
    expect(parseShopping('')).toEqual({ entries: [], issues: [] });
    expect(parseShopping('  \n\n')).toEqual({ entries: [], issues: [] });
  });

  it('the same name in two lines gives two products', () => {
    expect(rows('помидоры - 1 шт\nпомидоры - 500 г')).toEqual([
      ['помидоры', 1, 'шт', false],
      ['помидоры', 500, 'г', false],
    ]);
  });
});

describe('formatCount and shoppingText', () => {
  it('a number is written without extra zeros and a unit follows after a space', () => {
    expect(formatCount(1)).toBe('1');
    expect(formatCount(0.5)).toBe('0.5');
    expect(shoppingText([makeItem(), makeItem({ name: 'Сахар', count: 0.5 }), makeItem({ name: 'Яйца', count: 10, unit: '' })])).toBe(
      'Огурцы - 1 кг\nСахар - 0.5 кг\nЯйца - 10',
    );
    expect(shoppingText([])).toBe('');
  });

  it('text of the parsed list matches the canonical text of the products', () => {
    const entries = parseShopping(USER_EXAMPLE).entries;
    expect(shoppingText(entries)).toBe(
      'огурцы - 1 кг\nпомидоры маленькие - 1 шт\nпомидоры большие - 1 кг\nхлеб - 1 шт\nмолоко - 5 л\nмакароны паутинка - 1 упаковка\nбананы - 1 кг\nяйца - 1 упаковка',
    );
  });
});

describe('uncheckedShoppingText', () => {
  it('writes only the unchecked products, one line «name - count unit» each, without the checked ones', () => {
    const items = [
      makeItem({ name: 'огурцы', count: 1, unit: 'кг' }),
      makeItem({ name: 'хлеб', count: 2, unit: 'шт', check: true }),
      makeItem({ name: 'яйца', count: 10, unit: '' }),
    ];
    const copy = [...items];

    // «Хлеб» отмечен и не попадает в текст; порядок показа: овощи, животное, «Прочее».
    expect(uncheckedShoppingText(items)).toBe('огурцы - 1 кг\nяйца - 10');
    // Исходный массив и его объекты не меняются.
    expect(items).toEqual(copy);
  });

  it('follows the display order: by groups, alphabetically inside a group, whatever the field order', () => {
    const items = parseShopping('сахар - 1 кг\nмолоко - 5л\nбананы - 1 кг\nлук - 1 кг\nогурцы - 1 кг').entries;

    // Овощи по алфавиту («лук» раньше «огурцов»), затем фрукты, животное и «Прочее».
    expect(uncheckedShoppingText(items)).toBe(
      'лук - 1 кг\nогурцы - 1 кг\nбананы - 1 кг\nмолоко - 5 л\nсахар - 1 кг',
    );
  });

  it('a fractional count is written with a dot; an empty list and a list with everything checked give an empty text', () => {
    expect(uncheckedShoppingText([makeItem({ name: 'сахар', count: 0.5 })])).toBe('сахар - 0.5 кг');
    expect(uncheckedShoppingText([])).toBe('');
    expect(uncheckedShoppingText([makeItem({ check: true }), makeItem({ name: 'Хлеб', check: true })])).toBe('');
  });
});

describe('replaceShoppingLine', () => {
  it('replaces only the line with the given number', () => {
    expect(replaceShoppingLine('огурцы - 1 кг\n\nхлеб - 1 шт', 3, 'хлеб - 2 шт')).toBe('огурцы - 1 кг\n\nхлеб - 2 шт');
    expect(replaceShoppingLine('огурцы - 1 кг', 1, 'огурцы - 2 кг')).toBe('огурцы - 2 кг');
  });

  it('an empty text and a number outside the text leave the text unchanged', () => {
    expect(replaceShoppingLine('огурцы - 1 кг', 0, 'x')).toBe('огурцы - 1 кг');
    expect(replaceShoppingLine('огурцы - 1 кг', 2, 'x')).toBe('огурцы - 1 кг');
    expect(replaceShoppingLine('', 1, 'x')).toBe('');
    expect(replaceShoppingLine('огурцы - 1 кг', -1, 'x')).toBe('огурцы - 1 кг');
  });
});

describe('keepShoppingChecks', () => {
  const previous: readonly ShoppingItem[] = [
    makeItem({ name: 'огурцы', check: true }),
    makeItem({ name: 'хлеб', count: 1, unit: 'шт' }),
    makeItem({ name: 'молоко', count: 5, unit: 'л', check: true }),
  ];

  it('a product keeps its check when only its amount changed in the text', () => {
    const entries = parseShopping('огурцы - 2 кг\nхлеб - 1 шт\nмолоко - 5л').entries;

    expect(keepShoppingChecks(entries, previous).map((entry) => [entry.name, entry.check])).toEqual([
      ['огурцы', true],
      ['хлеб', false],
      ['молоко', true],
    ]);
  });

  it('a renamed product is not marked; checks are matched by name, not by line number', () => {
    const entries = parseShopping('молоко - 5л\nновый хлеб - 1 шт\nогурцы свежие - 1 кг').entries;

    expect(keepShoppingChecks(entries, previous).map((entry) => [entry.name, entry.check])).toEqual([
      ['молоко', true],
      ['новый хлеб', false],
      ['огурцы свежие', false],
    ]);
  });

  it('with repeated names checks are handed out in order and only as many as were marked', () => {
    const before = [makeItem({ name: 'помидоры', check: true }), makeItem({ name: 'помидоры', unit: 'г', check: true }), makeItem({ name: 'помидоры', unit: 'банка' })];
    const entries = parseShopping('помидоры - 1 шт\nпомидоры - 500 г\nпомидоры - 1 банка\nпомидоры - 2 шт').entries;

    expect(keepShoppingChecks(entries, before).map((entry) => entry.check)).toEqual([true, true, false, false]);
  });

  it('does not change the input arrays; unchecked previous products change nothing', () => {
    const entries = parseShopping('огурцы - 1 кг').entries;
    const before = [makeItem({ name: 'огурцы' })];

    const kept = keepShoppingChecks(entries, before);

    expect(kept[0]).toBe(entries[0]);
    expect(entries[0]?.check).toBe(false);
    expect(before[0]?.check).toBe(false);
  });
});

describe('compareShoppingNames', () => {
  it('sorts Russian names alphabetically regardless of case and «ё»; a space and a hyphen sort before letters', () => {
    expect(compareShoppingNames('молоко', 'огурцы')).toBeLessThan(0);
    expect(compareShoppingNames('Огурцы', '  огурцы ')).toBe(0);
    expect(compareShoppingNames('свёкла', 'Сельдерей')).toBeLessThan(0);
    expect(compareShoppingNames('бананы', 'яйца')).toBeLessThan(0);
    expect(compareShoppingNames('лук', 'лук красный')).toBeLessThan(0);
    expect(compareShoppingNames('лук красный', 'лук-порей')).toBeLessThan(0);
  });
});

describe('sortShopping', () => {
  it('groups go in their order — vegetables, fruits, bakery, animal, cereals, other; inside a group — alphabetically', () => {
    const milk = makeItem({ name: 'молоко', unit: 'л' });
    const cucumbers = makeItem({ name: 'огурцы' });
    const bread = makeItem({ name: 'хлеб', unit: 'шт' });
    const bananas = makeItem({ name: 'бананы' });
    const rice = makeItem({ name: 'рис', unit: 'кг' });
    const sugar = makeItem({ name: 'сахар', unit: 'кг' });

    expect(sortShopping([milk, bread, rice, sugar, bananas, cucumbers])).toEqual([cucumbers, bananas, bread, milk, rice, sugar]);
    expect(sortShopping([])).toEqual([]);
  });

  it('inside a group unchecked products come first alphabetically, checked ones after them, also alphabetically', () => {
    const cucumbers = makeItem({ name: 'огурцы' });
    const tomatoes = makeItem({ name: 'помидоры', unit: 'шт' });
    const onions = makeItem({ name: 'лук', unit: 'кг' });
    const checkedOnions = makeItem({ name: 'лук', unit: 'кг', check: true });
    const checkedCucumbers = makeItem({ name: 'огурцы', check: true });

    expect(sortShopping([cucumbers, tomatoes, onions])).toEqual([onions, cucumbers, tomatoes]);
    // Неотмеченные по алфавиту: лук, помидоры; отмеченные по алфавиту: лук, огурцы.
    expect(sortShopping([tomatoes, checkedCucumbers, onions, checkedOnions])).toEqual([
      onions,
      tomatoes,
      checkedOnions,
      checkedCucumbers,
    ]);
  });

  it('keeps the list order of equal names, returns the same objects in a new array and does not change the input', () => {
    const first = makeItem({ name: 'помидоры', unit: 'шт' });
    const second = makeItem({ name: 'помидоры', unit: 'банка' });
    const input = [second, first, makeItem({ name: 'огурцы' })];

    const sorted = sortShopping(input);

    expect(sorted).toEqual([input[2], second, first]);
    expect(sorted).not.toBe(input);
    expect(input[0]).toBe(second);
  });
});

describe('sectionShopping', () => {
  /** Разделы по одному в строке: «Заголовок:часть, часть…», часть — название или «заголовок[названия…]». */
  function outline(sections: readonly ShoppingSection[]): string[] {
    return sections.map((section) => {
      const parts = section.parts.map((part) =>
        part.title === ''
          ? String(part.items[0]?.name)
          : `${part.title}[${part.items.map((item) => item.name).join('|')}]`,
      );
      return `${section.title}:${parts.join(', ')}`;
    });
  }

  it('puts products into groups in display order, without empty groups; the order inside a group is kept', () => {
    const entries = parseShopping('молоко - 5л\nогурцы - 1 кг\nхлеб - 1 шт\nбананы - 1 кг\nрис - 1 кг\nсахар - 1 кг').entries;

    const sections = sectionShopping(sortShopping(entries));

    expect(sections.map((section) => [section.id, section.title])).toEqual([
      ['vegetables', 'Овощи'],
      ['fruits', 'Фрукты'],
      ['bakery', 'Хлебобулочные'],
      ['animal', 'Мясное (животного происхождения)'],
      ['cereals', 'Каши и крупы'],
      ['other', 'Прочее'],
    ]);
    expect(outline(sections)).toEqual([
      'Овощи:огурцы',
      'Фрукты:бананы',
      'Хлебобулочные:хлеб',
      'Мясное (животного происхождения):молоко',
      'Каши и крупы:рис',
      'Прочее:сахар',
    ]);
  });

  it('inside a group products with the same beginning of the name form a subgroup; a checked one stays after the rest', () => {
    const entries = parseShopping('помидоры маленькие - 1 шт\nогурцы - 1 кг\nпомидоры большие - 1 кг').entries;
    expect(outline(sectionShopping(sortShopping(entries)))).toEqual([
      'Овощи:огурцы, помидоры[помидоры большие|помидоры маленькие]',
    ]);

    const small = entries[0];
    if (small === undefined) {
      throw new Error('продукты не разобрались');
    }
    const marked = updateShoppingItem(entries, small, { check: true });
    expect(outline(sectionShopping(sortShopping(marked?.items ?? [])))).toEqual([
      'Овощи:огурцы, помидоры большие, помидоры маленькие',
    ]);
  });

  it('an empty list gives no sections; returns the same objects and does not change the input', () => {
    const entries = parseShopping('огурцы - 1 кг\nхлеб - 1 шт').entries;
    const before = [...entries];

    const sections = sectionShopping(sortShopping(entries));

    expect(sectionShopping([])).toEqual([]);
    expect(sections.map((section) => section.parts[0]?.items[0])).toEqual([entries[0], entries[1]]);
    expect(entries).toEqual(before);
  });
});

describe('setAllShoppingChecks', () => {
  it('marks all products: changed ones are new objects, those already marked stay the same objects', () => {
    const cucumbers = makeItem({ name: 'огурцы' });
    const bread = makeItem({ name: 'хлеб', unit: 'шт', check: true });
    const milk = makeItem({ name: 'молоко', unit: 'л' });
    const input = [cucumbers, bread, milk];

    const marked = setAllShoppingChecks(input, true);

    expect(marked.map((item) => [item.name, item.check])).toEqual([
      ['огурцы', true],
      ['хлеб', true],
      ['молоко', true],
    ]);
    expect(marked[0]).not.toBe(cucumbers);
    expect(marked[1]).toBe(bread);
    expect(input.map((item) => item.check)).toEqual([false, true, false]);
  });

  it('removes the mark from all products', () => {
    const marked = [makeItem({ name: 'огурцы', check: true }), makeItem({ name: 'хлеб', unit: 'шт' })];

    expect(setAllShoppingChecks(marked, false).map((item) => item.check)).toEqual([false, false]);
  });

  it('returns the same array when there is nothing to change, including an empty list', () => {
    const marked = [makeItem({ name: 'огурцы', check: true }), makeItem({ name: 'хлеб', unit: 'шт', check: true })];
    const unmarked = [makeItem({ name: 'огурцы' })];

    expect(setAllShoppingChecks(marked, true)).toBe(marked);
    expect(setAllShoppingChecks(unmarked, false)).toBe(unmarked);
    expect(setAllShoppingChecks([], true)).toEqual([]);
  });
});

describe('updateShoppingItem', () => {
  it('changes the count and returns a new product, keeping the others as the same objects in place', () => {
    const first = makeItem({ name: 'огурцы' });
    const second = makeItem({ name: 'хлеб' });
    const input = [first, second];

    const update = updateShoppingItem(input, first, { count: 2 });

    expect(update?.item).toEqual({ name: 'огурцы', count: 2, unit: 'кг', check: false });
    expect(update?.items).toEqual([update?.item, second]);
    expect(update?.items[1]).toBe(second);
    expect(update?.item).not.toBe(first);
    expect(input[0]).toBe(first);
    expect(input[0]?.count).toBe(1);
  });

  it('changes the check without reordering the array', () => {
    const first = makeItem({ name: 'огурцы' });
    const second = makeItem({ name: 'хлеб' });

    const update = updateShoppingItem([first, second], first, { check: true });

    expect(update?.items.map((item) => [item.name, item.check])).toEqual([
      ['огурцы', true],
      ['хлеб', false],
    ]);
  });

  it('keeps the extra fields of a list entry', () => {
    const entry: ShoppingEntry = { ...makeItem(), id: 'line-3', line: 3 };

    const update = updateShoppingItem([entry], entry, { check: true });

    expect(update?.item).toEqual({ ...entry, check: true });
  });

  it('returns null for a product that is not in the list', () => {
    expect(updateShoppingItem([], makeItem(), { check: true })).toBeNull();
  });
});

describe('parseStoredShopping', () => {
  it('parses an array into products with the four properties', () => {
    const text = JSON.stringify([
      { name: 'огурцы', count: 1, unit: 'кг', check: false },
      { name: 'яйца', count: 2, unit: 'упаковка', check: true },
    ]);

    expect(parseStoredShopping(text)).toEqual([
      { name: 'огурцы', count: 1, unit: 'кг', check: false },
      { name: 'яйца', count: 2, unit: 'упаковка', check: true },
    ]);
  });

  it('returns null for invalid JSON and for JSON that is not an array', () => {
    expect(parseStoredShopping('')).toBeNull();
    expect(parseStoredShopping('{oops')).toBeNull();
    expect(parseStoredShopping('{"name":"огурцы"}')).toBeNull();
    expect(parseStoredShopping('null')).toBeNull();
    expect(parseStoredShopping('[]')).toEqual([]);
  });

  it('skips entries without a name or with an amount that is not a non-negative number', () => {
    const text = JSON.stringify([
      { name: 'огурцы', count: 1, unit: 'кг', check: false },
      { name: '   ', count: 1, unit: 'кг', check: false },
      { count: 1, unit: 'кг', check: false },
      { name: 'хлеб', count: '1', unit: 'шт', check: false },
      { name: 'молоко', count: -1, unit: 'л', check: false },
      { name: 'соль', unit: 'шт', check: false },
      'строка',
      null,
      7,
    ]);

    expect(parseStoredShopping(text)).toEqual([{ name: 'огурцы', count: 1, unit: 'кг', check: false }]);
  });

  it('a missing unit is an empty string, a missing or non-boolean check is false, extra fields are dropped', () => {
    const text = JSON.stringify([
      { name: 'яйца', count: 10, extra: 1 },
      { name: 'хлеб', count: 1, unit: 5, check: 'yes' },
      { name: 'молоко', count: 1, unit: 'л', check: true },
    ]);

    expect(parseStoredShopping(text)).toEqual([
      { name: 'яйца', count: 10, unit: '', check: false },
      { name: 'хлеб', count: 1, unit: '', check: false },
      { name: 'молоко', count: 1, unit: 'л', check: true },
    ]);
  });
});

describe('serializeShopping', () => {
  it('writes only the four properties of each product', () => {
    const entry: ShoppingEntry = { ...makeItem({ name: 'С«кавычками» и \\ слэшем' }), id: 'line-1', line: 1 };
    expect(serializeShopping([entry])).toBe(
      JSON.stringify([{ name: 'С«кавычками» и \\ слэшем', count: 1, unit: 'кг', check: false }]),
    );
    expect(serializeShopping([])).toBe('[]');
  });

  it('round-trips through parseStoredShopping', () => {
    const items = [makeItem(), makeItem({ name: 'Яйца', count: 12, unit: '', check: true })];
    expect(parseStoredShopping(serializeShopping(items))).toEqual(items);
  });
});

describe('namePrefix', () => {
  it('takes the first three characters of the name regardless of case and edge spaces', () => {
    expect(namePrefix('огурцы')).toBe('огу');
    expect(namePrefix('  Молоко ')).toBe('мол');
    expect(namePrefix('МОЛОКО')).toBe('мол');
  });

  it('a name shorter than three characters is its own prefix', () => {
    expect(namePrefix('лук')).toBe('лук');
    expect(namePrefix('ук')).toBe('ук');
  });
});

describe('groupShopping', () => {
  /** Части списка по одной в строке: «заголовок[названия…]» или название одиночного продукта. */
  function outline(parts: readonly ShoppingGroup[]): string[] {
    return parts.map((part) =>
      part.title === ''
        ? String(part.items[0]?.name)
        : `${part.title}[${part.items.map((item) => item.name).join('|')}]`,
    );
  }

  it('products with the same beginning go together, at the place of the first one; the rest keep their order', () => {
    const entries = parseShopping('огурцы - 1 кг\nхлеб - 1 шт\nогурцы маринованные - 1 банка\nмолоко - 5л').entries;

    expect(outline(groupShopping(entries))).toEqual(['огурцы[огурцы|огурцы маринованные]', 'хлеб', 'молоко']);
  });

  it('a product with a unique beginning is a part without a title holding the same object', () => {
    const bread = makeItem({ name: 'хлеб' });
    const milk = makeItem({ name: 'молоко' });

    const parts = groupShopping([bread, milk]);

    expect(outline(parts)).toEqual(['хлеб', 'молоко']);
    expect(parts[0]?.title).toBe('');
    expect(parts[0]?.items[0]).toBe(bread);
  });

  it('the title is the common beginning of the names, without a trailing space', () => {
    const entries = parseShopping('помидоры маленькие - 1 шт\nпомидоры большие - 1 кг').entries;

    expect(groupShopping(entries)[0]?.title).toBe('помидоры');
  });

  it('letter case does not keep products apart; the title takes the letters of the first name', () => {
    const entries = parseShopping('Молоко - 5л\nмолоко топлёное - 1л').entries;

    expect(outline(groupShopping(entries))).toEqual(['Молоко[Молоко|молоко топлёное]']);
  });

  it('a short name groups only with names that start with it', () => {
    const entries = parseShopping('лук - 1 кг\nукроп - 1 пучок\nлук-порей - 1 пучок').entries;

    expect(outline(groupShopping(entries))).toEqual(['лук[лук|лук-порей]', 'укроп']);
  });

  it('a marked product is not grouped with an unmarked one with the same beginning', () => {
    const entries = parseShopping('молоко - 5л\nхлеб - 1 шт\nмолоко топлёное - 1л').entries;
    const milk = entries[0];
    const bakedMilk = entries[2];
    if (milk === undefined || bakedMilk === undefined) {
      throw new Error('продукты не разобрались');
    }

    const oneMarked = updateShoppingItem(entries, milk, { check: true });
    expect(outline(groupShopping(sortShopping(oneMarked?.items ?? [])))).toEqual(['хлеб', 'молоко топлёное', 'молоко']);

    const bothMarked = updateShoppingItem(oneMarked?.items ?? [], bakedMilk, { check: true });
    expect(outline(groupShopping(sortShopping(bothMarked?.items ?? [])))).toEqual(['хлеб', 'молоко[молоко|молоко топлёное]']);
  });

  it('an empty list gives no parts; the input array stays the same', () => {
    const entries = parseShopping('огурцы - 1 кг\nогурцы маринованные - 1 банка').entries;
    const before = [...entries];

    expect(groupShopping([])).toEqual([]);

    groupShopping(entries);

    expect(entries).toEqual(before);
  });
});

describe('removeShoppingLine', () => {
  const text = 'огурцы - 1 кг\nхлеб - 1 шт\nмолоко - 2 л';

  it('removes the line by its number, keeping the others in place', () => {
    expect(removeShoppingLine(text, 2)).toBe('огурцы - 1 кг\nмолоко - 2 л');
    expect(removeShoppingLine(text, 1)).toBe('хлеб - 1 шт\nмолоко - 2 л');
    expect(removeShoppingLine(text, 3)).toBe('огурцы - 1 кг\nхлеб - 1 шт');
  });

  it('leaves the text unchanged for a number outside the text or an empty text', () => {
    expect(removeShoppingLine(text, 0)).toBe(text);
    expect(removeShoppingLine(text, 4)).toBe(text);
    expect(removeShoppingLine('', 1)).toBe('');
  });

  it('of a single line leaves an empty text', () => {
    expect(removeShoppingLine('огурцы - 1 кг', 1)).toBe('');
  });
});
