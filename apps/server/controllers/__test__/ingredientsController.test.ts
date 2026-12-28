import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#models/IngredientModel.ts', () => ({ default: { findByIdAndDelete: vi.fn(), exists: vi.fn() } }));
vi.mock('#models/SandwichModel.ts', () => ({ default: { findOne: vi.fn() } }));
vi.mock('#utils/fileUtils.ts', () => ({ getTimeBasedFilename: vi.fn(() => 'base') }));
vi.mock('#utils/manageIngredientsImages.ts', () => ({
  removeAllIngredientImagesByImageBase: vi.fn(async () => {}),
  saveIngredientImages: vi.fn(),
}));
vi.mock('#utils/logger.ts', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const { deleteIngredient } = await import('../ingredientsController.ts');
const { default: Ingredient } = await import('#models/IngredientModel.ts');
const { default: Sandwich } = await import('#models/SandwichModel.ts');
const { removeAllIngredientImagesByImageBase } = await import('#utils/manageIngredientsImages.ts');

describe('deleteIngredient image-cleanup guard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // No sandwich references the ingredient, so deletion proceeds to the cleanup branch.
    vi.mocked(Sandwich.findOne).mockResolvedValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('removes the orphaned images when no sibling shares the imageBase', async () => {
    vi.mocked(Ingredient.findByIdAndDelete).mockResolvedValue({ _id: 'ing1', imageBase: 'base-1' });
    vi.mocked(Ingredient.exists).mockResolvedValue(null);

    await deleteIngredient('ing1');

    // The guard queries for a different ingredient on the same base, finds none, and deletes the images.
    expect(Ingredient.exists).toHaveBeenCalledWith({ imageBase: 'base-1', _id: { $ne: 'ing1' } });
    expect(removeAllIngredientImagesByImageBase).toHaveBeenCalledWith('base-1');
  });

  it('keeps the images when another ingredient still shares the imageBase', async () => {
    vi.mocked(Ingredient.findByIdAndDelete).mockResolvedValue({ _id: 'ing1', imageBase: 'base-1' });
    vi.mocked(Ingredient.exists).mockResolvedValue({ _id: 'sibling' } as never);

    await deleteIngredient('ing1');

    expect(Ingredient.exists).toHaveBeenCalledWith({ imageBase: 'base-1', _id: { $ne: 'ing1' } });
    expect(removeAllIngredientImagesByImageBase).not.toHaveBeenCalled();
  });
});
