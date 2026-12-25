/**
 * Категории продуктов списка покупок — группы, которыми продукты показываются в списке:
 * «Овощи», «Фрукты», «Хлебобулочные», «Мясное (животного происхождения)», «Каши и крупы» и «Прочее».
 * Категорию определяет словарь корней (shoppingDictionary.ts): чистая логика без DOM.
 */
import type { ShoppingCategoryEntry } from './shoppingDictionary';
import { ANIMAL, BAKERY, CEREALS, FRUITS, GROCERIES, VEGETABLES } from './shoppingDictionary';

/** Идентификатор группы, в которой продукт показывается в списке покупок. */
export type ShoppingCategoryId = 'vegetables' | 'fruits' | 'bakery' | 'animal' | 'cereals' | 'other';

/** Группа продуктов списка покупок. */
export interface ShoppingCategory {
  readonly id: ShoppingCategoryId;
  /** Заголовок группы на экране. */
  readonly title: string;
}

/** Группы в порядке показа; «Прочее» — последняя. */
export const SHOPPING_CATEGORIES: readonly ShoppingCategory[] = [
  { id: 'vegetables', title: 'Овощи' },
  { id: 'fruits', title: 'Фрукты' },
  { id: 'bakery', title: 'Хлебобулочные' },
  { id: 'animal', title: 'Мясное (животного происхождения)' },
  { id: 'cereals', title: 'Каши и крупы' },
  { id: 'other', title: 'Прочее' },
];

/**
 * Словарь по группам. «Прочее» тоже имеет словарь — не для группировки (туда попадает всё
 * нераспознанное), а чтобы продукты с «пищевым» словом в названии не уезжали в пищевую группу
 * по короткому корню: «кетчуп» — не рыба «кета», «масло оливковое» — не оливки.
 */
const DICTIONARY: Readonly<Record<ShoppingCategoryId, readonly ShoppingCategoryEntry[]>> = {
  vegetables: VEGETABLES,
  fruits: FRUITS,
  bakery: BAKERY,
  animal: ANIMAL,
  cereals: CEREALS,
  other: GROCERIES,
};

/** Все корни словаря в порядке групп — по ним ищет shoppingCategory. */
const ROOTS: readonly { readonly id: ShoppingCategoryId; readonly root: string }[] = SHOPPING_CATEGORIES.flatMap(
  (category) =>
    DICTIONARY[category.id].flatMap((entry) =>
      entry.roots.map((root) => ({ id: category.id, root })),
    ),
);

/** Название для поиска и сортировки: нижний регистр, «ё» заменено на «е», без пробелов по краям. */
export function normalizeShoppingName(name: string): string {
  return name.trim().toLowerCase().replace(/ё/g, 'е');
}

/** Слова названия — как их видит поиск: в нормализованном виде; разделители — любые знаки, кроме букв. */
export function nameWords(name: string): readonly string[] {
  return normalizeShoppingName(name).split(/[^а-яa-z]+/u).filter((word) => word !== '');
}

/** Совпадение корня со словом названия: группа, корень, номер слова и уточнение ли это слово. */
interface RootMatch {
  readonly id: ShoppingCategoryId;
  readonly root: string;
  readonly word: number;
  /** Слово стоит после предлога — «пирожки с капустой», «приправа для курицы»: это уточнение, а не сам продукт. */
  readonly detail: boolean;
}

/** Предлоги: слово после них описывает состав или назначение продукта. */
const PREPOSITIONS: ReadonlySet<string> = new Set([
  'с', 'со', 'из', 'без', 'для', 'в', 'во', 'на', 'к', 'ко', 'по', 'под', 'над', 'о', 'об', 'от', 'до', 'при', 'через',
]);

/** Лучше совпадение, чьё слово — не уточнение; затем — с более длинным корнем; затем — с более ранним словом. */
function isBetterMatch(candidate: RootMatch, best: RootMatch): boolean {
  if (candidate.detail !== best.detail) {
    return !candidate.detail;
  }
  if (candidate.root.length !== best.root.length) {
    return candidate.root.length > best.root.length;
  }
  return candidate.word < best.word;
}

/**
 * Группа продукта по его названию. Слово названия узнаёт корень, если слово начинается с него.
 * Из всех совпадений выбирается одно: сначала — совпадение со словом, которое не стоит после предлога
 * («пирожки с капустой» — выпечка, «приправа для курицы» — «Прочее»), затем — с самым длинным корнем
 * («печенье» длиннее «печен» — печени; «оливковое масло» не станет оливками), при равной длине —
 * корень, чьё слово стоит в названии раньше («йогурт с персиком» — йогурт). Название без совпадений
 * относится к «Прочему».
 */
export function shoppingCategory(name: string): ShoppingCategoryId {
  const words = nameWords(name);
  let best: RootMatch | null = null;
  for (const { id, root } of ROOTS) {
    const word = words.findIndex((candidate) => candidate.startsWith(root));
    if (word === -1) {
      continue;
    }
    const match: RootMatch = {
      id,
      root,
      word,
      detail: word > 0 && PREPOSITIONS.has(words[word - 1] ?? ''),
    };
    if (best === null || isBetterMatch(match, best)) {
      best = match;
    }
  }
  return best?.id ?? 'other';
}
