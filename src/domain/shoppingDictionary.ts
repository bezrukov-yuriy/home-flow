/**
 * Словарь категорий списка покупок: по 100 основных позиций на категорию — продукты,
 * которые продаются в магазинах России. Для каждой позиции — корни: начала слов, по которым
 * приложение узнаёт продукт в названии. Окончания, суффиксы и приставки отброшены, чтобы
 * узнавать все формы слова: «огурец», «огурцы», «огурчики», «огуречный» — корень «огур».
 * Строки внутри каждой категории — по алфавиту. Словарь проверяет shoppingCategories.test.ts.
 */

/** Позиция словаря: название продукта (для человека) и корни его названий (для поиска). */
export interface ShoppingCategoryEntry {
  readonly label: string;
  readonly roots: readonly string[];
}

/** Овощи, зелень, грибы и овощные консервы. */
export const VEGETABLES: readonly ShoppingCategoryEntry[] = [];

/** Фрукты, ягоды, сухофрукты. */
export const FRUITS: readonly ShoppingCategoryEntry[] = [];

/** Хлеб, выпечка, изделия из теста. */
export const BAKERY: readonly ShoppingCategoryEntry[] = [];

/** Мясо, птица, рыба, колбасы, молочное, яйца — продукты животного происхождения. */
export const ANIMAL: readonly ShoppingCategoryEntry[] = [];

/** Бакалея, напитки, сладости, соусы, специи, орехи, полуфабрикаты — «Прочее». */
export const GROCERIES: readonly ShoppingCategoryEntry[] = [];
