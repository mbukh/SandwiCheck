import { type IngredientType, MAX_INGREDIENTS_COUNT, PORTION, PRODUCT, TYPE } from '@sandwicheck/shared';
import type { Ingredient, SandwichLayer } from '@/types/domain';
import {
  getPickerOptions,
  moveLayer,
  replaceIngredient,
  searchIngredients,
  suggestNextLayer,
} from '@/utils/builder-utils';

const ingredient = (
  id: string,
  type: IngredientType,
  dietaryPreferences: Ingredient['dietaryPreferences'] = [],
): Ingredient => ({ id, name: id, type, imageBase: id, dietaryPreferences, displayPriority: 1 });

const layer = (item: Ingredient, layerInstanceId: string = item.id): SandwichLayer => ({
  ...item,
  layerInstanceId,
  portion: PORTION.full,
});

const rye = ingredient('rye', TYPE.bread);
const wrap = ingredient('wrap', TYPE.bread);
const beef = ingredient('beef', TYPE.protein, [PRODUCT.meat]);
const tofu = ingredient('tofu', TYPE.protein);
const cheddar = ingredient('cheddar', TYPE.cheese, [PRODUCT.dairy]);
const pickles = ingredient('pickles', TYPE.toppings);
const mustard = ingredient('mustard', TYPE.condiments);

const catalog = {
  [TYPE.bread]: [rye, wrap],
  [TYPE.protein]: [beef, tofu],
  [TYPE.cheese]: [cheddar],
  [TYPE.toppings]: [pickles],
  [TYPE.condiments]: [mustard],
};

const names = (layers: SandwichLayer[]): string[] => layers.map((item) => item.name);

describe('moveLayer', () => {
  const layers = [layer(rye), layer(beef), layer(pickles), layer(mustard)];

  it('moves a layer and keeps the order of the others', () => {
    expect(names(moveLayer(layers, 1, 3))).toEqual(['rye', 'pickles', 'mustard', 'beef']);
    expect(names(moveLayer(layers, 3, 1))).toEqual(['rye', 'mustard', 'beef', 'pickles']);
  });

  it('never puts a layer below the bread or past the top', () => {
    expect(names(moveLayer(layers, 2, -5))).toEqual(['rye', 'pickles', 'beef', 'mustard']);
    expect(names(moveLayer(layers, 1, 99))).toEqual(['rye', 'pickles', 'mustard', 'beef']);
  });

  it('does not move the bread', () => {
    expect(moveLayer(layers, 0, 2)).toBe(layers);
  });
});

describe('replaceIngredient', () => {
  it('keeps the portion and identity of the layer', () => {
    const doubleBeef = { ...layer(beef, 'layer-1'), portion: PORTION.double };

    expect(replaceIngredient(doubleBeef, cheddar)).toMatchObject({
      name: 'cheddar',
      portion: PORTION.double,
      layerInstanceId: 'layer-1',
    });
  });

  it('only swaps bread with bread', () => {
    expect(replaceIngredient(layer(rye), wrap).name).toBe('wrap');
    expect(replaceIngredient(layer(rye), beef).name).toBe('rye');
    expect(replaceIngredient(layer(beef), rye).name).toBe('beef');
  });
});

describe('getPickerOptions', () => {
  it('hides what would mix meat and dairy in a kosher sandwich', () => {
    const args = { catalog, otherLayers: [layer(rye), layer(beef)], type: TYPE.cheese };

    expect(getPickerOptions({ ...args, hasToBeKosher: true })).toEqual({ options: [], hiddenByKosherCount: 1 });
    expect(getPickerOptions({ ...args, hasToBeKosher: false })).toEqual({
      options: [cheddar],
      hiddenByKosherCount: 0,
    });
  });

  it('keeps the current ingredient selectable when it is no longer on offer', () => {
    const retired = layer(ingredient('retired', TYPE.protein));
    const { options } = getPickerOptions({
      catalog,
      type: TYPE.protein,
      otherLayers: [layer(rye)],
      hasToBeKosher: false,
      current: retired,
    });

    expect(names(options)).toEqual(['retired', 'beef', 'tofu']);
  });
});

describe('suggestNextLayer', () => {
  it('offers the category that follows the top layer, as a full portion', () => {
    const next = suggestNextLayer({ catalog, layers: [layer(rye), layer(tofu)], hasToBeKosher: false });

    expect(next).toMatchObject({ name: 'cheddar', portion: PORTION.full });
    expect(next?.layerInstanceId).toBeTruthy();
  });

  it('skips a category with nothing kosher to offer', () => {
    const next = suggestNextLayer({ catalog, layers: [layer(rye), layer(beef)], hasToBeKosher: true });

    expect(next?.name).toBe('pickles');
  });

  it('offers nothing when the sandwich is full', () => {
    const fillings = Array.from({ length: MAX_INGREDIENTS_COUNT - 1 }, (_, index) => layer(pickles, `layer-${index}`));

    expect(suggestNextLayer({ catalog, layers: [layer(rye), ...fillings], hasToBeKosher: false })).toBeNull();
  });
});

describe('searchIngredients', () => {
  const jalapenos = ingredient('Jalapeños', TYPE.toppings);
  const feta = ingredient('Feta', TYPE.cheese);
  const honeyMustard = ingredient('Honey Mustard', TYPE.condiments);
  const creamCheese = ingredient('Cream Cheese', TYPE.condiments);
  const all = [jalapenos, feta, honeyMustard, creamCheese];

  it.each([
    ['jalapeno', [jalapenos]],
    ['MUST hon', [honeyMustard]],
    ['cheese', [creamCheese, feta]],
    ['honey feta', []],
  ])('finds "%s" by name first, then by category, in any order of words', (query, expected) => {
    expect(searchIngredients(all, query)).toEqual(expected);
  });
});
