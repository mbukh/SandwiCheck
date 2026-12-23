import { type IngredientType, isBreadType, MAX_INGREDIENTS_COUNT, PORTION, TYPE } from '@sandwicheck/shared';
import { getNextIngredientType } from '@/constants/ingredients-constants';
import type { Ingredient, SandwichLayer } from '@/types/domain';
import { withLayerInstanceId } from './layer-instance-utils';
import { doesStayKosherWithIngredient } from './sandwich-utils';

type Catalog = Record<string, Ingredient[]>;

/** Categories a non-bread layer can switch between, in the order they are offered. */
export const FILLING_TYPES: IngredientType[] = [TYPE.protein, TYPE.cheese, TYPE.toppings, TYPE.condiments];

export const canAddLayer = (layers: SandwichLayer[]): boolean =>
  layers.length > 0 && layers.length < MAX_INGREDIENTS_COUNT;

/** Bread is the base of the sandwich: it can be swapped for another bread, never moved or removed. */
export const isPinnedLayer = (layer: SandwichLayer | undefined): boolean => Boolean(layer && isBreadType(layer.type));

/** Moves a layer, clamped so nothing goes below the bread. Returns the same array when nothing changes. */
export const moveLayer = (layers: SandwichLayer[], from: number, to: number): SandwichLayer[] => {
  const moved = layers[from];
  const lowest = isPinnedLayer(layers[0]) ? 1 : 0;
  const target = Math.min(Math.max(to, lowest), layers.length - 1);
  if (!moved || isPinnedLayer(moved) || target === from) {
    return layers;
  }
  const next = layers.filter((_, index) => index !== from);
  next.splice(target, 0, moved);
  return next;
};

/** Swaps the ingredient of a layer, keeping its place and portion. Bread only swaps with bread. */
export const replaceIngredient = (layer: SandwichLayer, ingredient: Ingredient): SandwichLayer =>
  isBreadType(layer.type) === isBreadType(ingredient.type)
    ? { ...ingredient, portion: layer.portion, layerInstanceId: layer.layerInstanceId }
    : layer;

export const areLayersEqual = (first: SandwichLayer[], second: SandwichLayer[]): boolean =>
  first.length === second.length &&
  first.every((layer, index) => {
    const other = second[index];
    return (
      layer.layerInstanceId === other?.layerInstanceId && layer.id === other?.id && layer.portion === other?.portion
    );
  });

interface PickerOptionsArgs {
  catalog: Catalog;
  type: string;
  /** Layers the picked ingredient will sit next to, without the layer being edited. */
  otherLayers: SandwichLayer[];
  hasToBeKosher: boolean;
  current?: SandwichLayer;
}

export interface PickerOptions {
  options: Ingredient[];
  hiddenByKosherCount: number;
}

/** Ingredients a layer may switch to within one category. */
export const getPickerOptions = ({
  catalog,
  type,
  otherLayers,
  hasToBeKosher,
  current,
}: PickerOptionsArgs): PickerOptions => {
  const all = catalog[type] ?? [];
  const allowed = hasToBeKosher
    ? all.filter((ingredient) => doesStayKosherWithIngredient(ingredient, { ingredients: otherLayers }))
    : all;

  // A layer loaded from cache may no longer be on offer: keep it selectable so it is never swapped silently.
  const isCurrentMissing = current?.type === type && !allowed.some((ingredient) => ingredient.id === current.id);

  return {
    options: isCurrentMissing ? [current, ...allowed] : allowed,
    hiddenByKosherCount: all.length - allowed.length,
  };
};

const normalizeText = (text: string): string => text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase();

/** Ingredients that contain every word of the query: found by name first, then with the help of their category. */
export const searchIngredients = (ingredients: Ingredient[], query: string): Ingredient[] => {
  const words = normalizeText(query).split(/\s+/);
  const hasAllWords = (text: string): boolean => words.every((word) => normalizeText(text).includes(word));

  const byName = ingredients.filter(({ name }) => hasAllWords(name));
  const byCategory = ingredients.filter(({ name, type }) => !hasAllWords(name) && hasAllWords(`${name} ${type}`));
  return [...byName, ...byCategory];
};

interface LayerOptionsArgs {
  catalog: Catalog;
  layers: SandwichLayer[];
  layer: SandwichLayer;
  hasToBeKosher: boolean;
}

/** Ingredients a layer of the sandwich may be swapped for without leaving its category. */
export const getLayerOptions = ({ catalog, layers, layer, hasToBeKosher }: LayerOptionsArgs): Ingredient[] => {
  const otherLayers = layers.filter((item) => item !== layer);
  return getPickerOptions({ catalog, type: layer.type, otherLayers, hasToBeKosher, current: layer }).options;
};

interface SuggestLayerArgs {
  catalog: Catalog;
  layers: SandwichLayer[];
  hasToBeKosher: boolean;
}

/**
 * Builds the layer offered by "Add layer": a random ingredient of the category that usually follows
 * the current top layer, skipping categories that have nothing to offer.
 */
export const suggestNextLayer = ({ catalog, layers, hasToBeKosher }: SuggestLayerArgs): SandwichLayer | null => {
  const topLayer = layers.at(-1);
  if (!topLayer || !canAddLayer(layers)) {
    return null;
  }

  const startIndex = FILLING_TYPES.indexOf(getNextIngredientType(topLayer.type));
  const typesInOrder = [...FILLING_TYPES.slice(startIndex), ...FILLING_TYPES.slice(0, startIndex)];

  for (const type of typesInOrder) {
    const { options } = getPickerOptions({ catalog, type, otherLayers: layers, hasToBeKosher });
    const ingredient = options[Math.floor(Math.random() * options.length)];
    if (ingredient) {
      return withLayerInstanceId({ ...ingredient, portion: PORTION.full }, true);
    }
  }

  return null;
};
