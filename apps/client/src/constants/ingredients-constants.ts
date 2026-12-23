/*
 * CLIENT-ONLY ingredient UI helpers: add-layer type ordering, image paths
 * and cache TTL. The ingredient domain vocabulary (TYPE, PORTION,
 * DIETARY_PREFERENCE, isBreadType, …) lives in @sandwicheck/shared — import it
 * from there directly.
 */
import { type IngredientCategory, type IngredientType, PORTION, TYPE } from '@sandwicheck/shared';

export const INGREDIENTS_IMAGES_PATH = 'uploads/ingredients/';

/** Order for "next type" when adding a layer: bread → protein → cheese → toppings → condiments */
const TYPE_ORDER: IngredientCategory[] = [TYPE.bread, TYPE.protein, TYPE.cheese, TYPE.toppings, TYPE.condiments];

/**
 * Returns the next ingredient type after topType for the add-layer flow.
 * bread→protein→cheese→toppings→condiments; condiments returns condiments.
 */
export const getNextIngredientType = (topType: IngredientType): IngredientType => {
  const i = TYPE_ORDER.indexOf(topType as IngredientCategory);
  if (i === -1 || i >= TYPE_ORDER.length - 1) return TYPE.condiments;
  return TYPE_ORDER[i + 1] ?? TYPE.condiments;
};

export const DEFAULT_PORTION = PORTION.full;

export const EXTENSION = 'png';

export const INGREDIENTS_CACHE_TIME_OUT_MINS = 5;
