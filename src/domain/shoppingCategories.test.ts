import { describe, expect, it } from 'vitest';
import type { ShoppingCategoryEntry } from './shoppingDictionary';
import { ANIMAL, BAKERY, CEREALS, FRUITS, GROCERIES, VEGETABLES } from './shoppingDictionary';
import type { ShoppingCategoryId } from './shoppingCategories';
import { nameWords, normalizeShoppingName, SHOPPING_CATEGORIES, shoppingCategory } from './shoppingCategories';

const DICTIONARIES: readonly (readonly [ShoppingCategoryId, readonly ShoppingCategoryEntry[]])[] = [
  ['vegetables', VEGETABLES],
  ['fruits', FRUITS],
  ['bakery', BAKERY],
  ['animal', ANIMAL],
  ['cereals', CEREALS],
  ['other', GROCERIES],
];

/** Реальные названия продуктов — как их пишут в списках покупок и на ценниках магазинов России. */
const EXAMPLES: Record<ShoppingCategoryId, readonly string[]> = {
  vegetables: [
    'картофель', 'картошка', 'картофельное пюре', 'морковь', 'морковь по-корейски', 'лук', 'лук-порей', 'зелёный лук',
    'чеснок', 'капуста', 'цветная капуста', 'свёкла', 'помидоры', 'томатная паста', 'огурцы', 'огурчики',
    'огурцы маринованные', 'перец болгарский', 'баклажаны', 'кабачки', 'цукини', 'тыква', 'редис', 'грибы',
    'шампиньоны', 'зелень', 'укроп', 'петрушка', 'салат листовой', 'горошек консервированный', 'оливки', 'маслины',
    'лечо', 'имбирь',
  ],
  fruits: [
    'яблоки', 'груша', 'сливы', 'абрикосы', 'персики', 'гранат', 'хурма', 'бананы', 'лимоны', 'лайм', 'апельсины',
    'мандарины', 'грейпфрут', 'киви', 'манго', 'ананас', 'виноград', 'клубника', 'малина', 'черника', 'клюква',
    'арбуз', 'дыня', 'вишня', 'изюм', 'курага', 'чернослив', 'сухофрукты', 'ягоды',
  ],
  bakery: [
    'хлеб', 'хлеб бородинский', 'хлебцы', 'батон', 'булка', 'булочки', 'багет', 'лаваш', 'лепёшка', 'пирожки',
    'пирог', 'кекс', 'пончики', 'эклеры', 'круассан', 'рогалик', 'плюшка', 'тесто слоёное', 'сухари', 'сушки',
    'баранки', 'гренки', 'тосты', 'крекеры', 'печенье', 'пряники', 'вафли', 'блины', 'оладьи',
  ],
  animal: [
    'мясо', 'говядина', 'телятина', 'свинина', 'баранина', 'курица', 'куриное филе', 'филе куриное', 'цыплёнок',
    'индейка', 'утка', 'фарш', 'котлеты', 'шашлык', 'колбаса', 'сервелат', 'салями', 'сосиски', 'ветчина', 'бекон',
    'печень', 'сало', 'вырезка', 'грудинка', 'рыба', 'лосось', 'сёмга', 'форель', 'горбуша', 'треска', 'минтай',
    'хек', 'скумбрия', 'селёдка', 'сельдь', 'окунь', 'судак', 'щука', 'тилапия', 'тунец', 'икра', 'шпроты',
    'креветки', 'крабовые палочки', 'кальмары', 'молоко', 'молоко топлёное', 'кефир', 'ряженка', 'йогурт', 'творог',
    'творожок', 'сыр', 'сырок', 'плавленый сыр', 'моцарелла', 'сметана', 'сливки', 'сливочное масло',
    'масло сливочное', 'сгущёнка', 'яйца', 'яйцо',
  ],
  cereals: [
    'рис', 'рис басмати', 'рис круглозёрный', 'гречка', 'гречневая крупа', 'гречневая каша', 'овсянка',
    'овсяные хлопья', 'геркулес', 'манка', 'манная каша', 'пшено', 'пшёнка', 'пшённая каша', 'перловка',
    'перловая крупа', 'ячневая крупа', 'кукурузная крупа', 'кускус', 'булгур', 'киноа', 'полба', 'толокно',
    'мюсли', 'гранола', 'отруби овсяные', 'пшеница', 'рожь', 'овёс', 'просо', 'сорго', 'тефф', 'камут',
    'спельта', 'фрике', 'солод ячменный', 'каша 5 злаков', 'каша рисовая с молоком', 'нут', 'маш',
    'чечевица красная',
  ],
  other: [
    'сахар', 'соль', 'мука', 'масло', 'масло подсолнечное', 'масло оливковое', 'оливковое масло', 'макароны',
    'лапша', 'спагетти', 'орехи', 'кетчуп', 'майонез', 'горчица', 'соевый соус',
    'чай', 'чай зелёный', 'кофе', 'вода', 'сок', 'лимонад', 'шоколад', 'шоколад молочный', 'конфеты', 'мармелад',
    'зефир', 'торт', 'пирожное', 'чипсы', 'пельмени', 'мороженое',
    // Не продукты: в «Прочее» попадают без словаря.
    'туалетная бумага', 'салфетки', 'мыло', 'стиральный порошок', 'зубная щётка', 'батарейки',
  ],
};

describe('SHOPPING_CATEGORIES', () => {
  it('lists the groups in display order with Russian titles, «Прочее» last', () => {
    expect(SHOPPING_CATEGORIES.map((category) => [category.id, category.title])).toEqual([
      ['vegetables', 'Овощи'],
      ['fruits', 'Фрукты'],
      ['bakery', 'Хлебобулочные'],
      ['animal', 'Мясное (животного происхождения)'],
      ['cereals', 'Каши и крупы'],
      ['other', 'Прочее'],
    ]);
  });
});

describe('словарь категорий', () => {
  it('holds at least 100 positions in each food category, at least 50 in «Каши и крупы» and at least 80 in «Прочее»', () => {
    const expected: Record<ShoppingCategoryId, number> = {
      vegetables: 100,
      fruits: 100,
      bakery: 100,
      animal: 100,
      cereals: 50,
      other: 80,
    };
    for (const [id, entries] of DICTIONARIES) {
      expect(entries.length, id).toBeGreaterThanOrEqual(expected[id]);
    }
  });

  it('every position has a Russian label and from 1 to 4 roots; labels and roots never repeat', () => {
    const labels = new Set<string>();
    const roots = new Set<string>();
    for (const [id, entries] of DICTIONARIES) {
      for (const entry of entries) {
        expect(entry.label, `${id}: ${entry.label}`).toMatch(/^[А-ЯЁ][а-яёА-ЯЁ0-9 ()«»\-,.-]+$/u);
        expect(labels.has(entry.label), `label повторяется: ${entry.label}`).toBe(false);
        labels.add(entry.label);
        expect(entry.roots.length, `${id}: ${entry.label}`).toBeGreaterThanOrEqual(1);
        expect(entry.roots.length, `${id}: ${entry.label}`).toBeLessThanOrEqual(4);
        for (const root of entry.roots) {
          expect(roots.has(root), `корень повторяется: ${root}`).toBe(false);
          roots.add(root);
        }
      }
    }
  });

  it('roots are lowercase Cyrillic without «ё», at least 3 characters long', () => {
    for (const [, entries] of DICTIONARIES) {
      for (const entry of entries) {
        for (const root of entry.roots) {
          expect(root, `${entry.label}: ${root}`).toMatch(/^[а-я]{3,}$/u);
        }
      }
    }
  });

  it('positions are sorted by label and every label is recognised by the roots of its own category', () => {
    for (const [id, entries] of DICTIONARIES) {
      const labels = entries.map((entry) => entry.label);
      const sorted = [...labels].sort((a, b) => {
        const left = normalizeShoppingName(a);
        const right = normalizeShoppingName(b);
        return left < right ? -1 : left > right ? 1 : 0;
      });
      expect(sorted, id).toEqual(labels);
      for (const entry of entries) {
        expect(shoppingCategory(entry.label), `${id}: ${entry.label}`).toBe(id);
      }
    }
  });
});

describe('normalizeShoppingName and nameWords', () => {
  it('lowercases the name, turns «ё» into «е» and trims it', () => {
    expect(normalizeShoppingName('  Сливочное Молоко ')).toBe('сливочное молоко');
    expect(normalizeShoppingName('Ёлка')).toBe('елка');
  });

  it('splits the name into words: spaces, hyphens, digits and punctuation are separators, Latin letters are words too', () => {
    expect(nameWords('Куриное филе')).toEqual(['куриное', 'филе']);
    expect(nameWords('лук-порей')).toEqual(['лук', 'порей']);
    expect(nameWords('Кофе 3-в-1')).toEqual(['кофе', 'в']);
    expect(nameWords('Сливки 33%')).toEqual(['сливки']);
    expect(nameWords('  ')).toEqual([]);
    expect(nameWords('Снежок «Лето»')).toEqual(['снежок', 'лето']);
  });
});

describe('shoppingCategory', () => {
  for (const [id, names] of Object.entries(EXAMPLES) as [ShoppingCategoryId, readonly string[]][]) {
    it(`real product names go to «${SHOPPING_CATEGORIES.find((category) => category.id === id)?.title ?? id}»`, () => {
      for (const name of names) {
        expect(shoppingCategory(name), name).toBe(id);
      }
    });
  }

  it('letter case and «ё» do not matter', () => {
    expect(shoppingCategory('ОГУРЦЫ')).toBe('vegetables');
    expect(shoppingCategory('Свёкла')).toBe('vegetables');
    expect(shoppingCategory('СЁМГА')).toBe('animal');
    expect(shoppingCategory('ЛепЁшка')).toBe('bakery');
  });

  it('a root is the beginning of a word: the same root recognises all the forms of the word', () => {
    for (const name of ['огурец', 'огурцы', 'огурчики', 'огуречный']) {
      expect(shoppingCategory(name), name).toBe('vegetables');
    }
    for (const name of ['курица', 'курицу', 'куриная', 'куриные']) {
      expect(shoppingCategory(name), name).toBe('animal');
    }
    for (const name of ['картофель', 'картошка', 'картошечка', 'картофельный']) {
      expect(shoppingCategory(name), name).toBe('vegetables');
    }
  });

  it('a word in the middle of a longer word is not a root match', () => {
    // «полукопчёная» не содержит слова «лук»: совпадение ищется только в начале слова.
    expect(shoppingCategory('Колбаса полукопчёная')).toBe('animal');
  });

  it('with roots of several categories the longest root wins', () => {
    expect(shoppingCategory('масло сливочное')).toBe('animal');
    expect(shoppingCategory('сливочное масло')).toBe('animal');
    expect(shoppingCategory('масло подсолнечное')).toBe('other');
    expect(shoppingCategory('масло оливковое')).toBe('other');
    expect(shoppingCategory('оливковое масло')).toBe('other');
    expect(shoppingCategory('печенье')).toBe('bakery');
    expect(shoppingCategory('печенье овсяное')).toBe('bakery');
    expect(shoppingCategory('печень куриная')).toBe('animal');
    expect(shoppingCategory('кетчуп')).toBe('other');
    expect(shoppingCategory('кета')).toBe('animal');
    expect(shoppingCategory('баранки')).toBe('bakery');
    expect(shoppingCategory('баранина')).toBe('animal');
    expect(shoppingCategory('шоколад молочный')).toBe('other');
    expect(shoppingCategory('пирожное')).toBe('other');
    expect(shoppingCategory('пирожок')).toBe('bakery');
    expect(shoppingCategory('лимонад')).toBe('other');
    expect(shoppingCategory('лимон')).toBe('fruits');
    expect(shoppingCategory('салфетки')).toBe('other');
    expect(shoppingCategory('сало')).toBe('animal');
    expect(shoppingCategory('салат')).toBe('vegetables');
  });

  it('a cereal is recognised by a noun: an adjective from a cereal does not pull another product into «Каши и крупы»', () => {
    expect(shoppingCategory('хлеб пшеничный')).toBe('bakery');
    expect(shoppingCategory('пшеничный хлеб')).toBe('bakery');
    expect(shoppingCategory('хлеб ржаной')).toBe('bakery');
    expect(shoppingCategory('пшеничная мука')).toBe('other');
    expect(shoppingCategory('пшеничная лапша')).toBe('other');
    expect(shoppingCategory('пшеничная каша')).toBe('cereals');
    expect(shoppingCategory('пшеничная крупа')).toBe('cereals');
    expect(shoppingCategory('мёд гречишный')).toBe('other');
    expect(shoppingCategory('овсяное молоко')).toBe('other');
    expect(shoppingCategory('рисовый уксус')).toBe('other');
    expect(shoppingCategory('гороховая каша')).toBe('vegetables');
    expect(shoppingCategory('каштаны')).toBe('other');
    expect(shoppingCategory('кукурузное масло')).toBe('other');
  });

  it('a cereal word after a preposition is a detail and stays a cereal: «каша с тыквой», «рис с овощами»', () => {
    expect(shoppingCategory('каша с тыквой')).toBe('cereals');
    expect(shoppingCategory('рис с овощами')).toBe('cereals');
    expect(shoppingCategory('тыквенная каша')).toBe('vegetables');
  });

  it('with roots of equal length the earlier word wins', () => {
    expect(shoppingCategory('йогурт с персиком')).toBe('animal');
    expect(shoppingCategory('сок апельсиновый')).toBe('fruits');
  });

  it('names without dictionary words go to «Прочее»', () => {
    for (const name of ['', '  ', '123', 'xyz', 'туалетная бумага', 'подгузники', 'фольга', 'шампунь']) {
      expect(shoppingCategory(name), JSON.stringify(name)).toBe('other');
    }
  });
});
