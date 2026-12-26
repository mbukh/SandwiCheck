import { type IngredientDto, type IngredientFilterDto, isBreadType, TYPE } from '@sandwicheck/shared';
import createHttpError from 'http-errors';
import Ingredient, { type IngredientDocument } from '#models/IngredientModel.ts';
import Sandwich from '#models/SandwichModel.ts';
import type { UploadedImages } from '#types/app.ts';
import { getTimeBasedFilename } from '#utils/fileUtils.ts';
import { removeAllIngredientImagesByImageBase, saveIngredientImages } from '#utils/manageIngredientsImages.ts';

/*
 * @desc    Fetch all ingredients
 * @route   GET /api/ingredients
 * @access  Public
 */
export const getIngredients = async (filter: IngredientFilterDto): Promise<IngredientDocument[]> => {
  const { dietaryPreferences, type, sortBy } = filter;
  const query: Record<string, unknown> = {};

  if (dietaryPreferences) {
    // Accept the same "," / "|" list dialect as the sandwiches endpoint.
    query.dietaryPreferences = { $all: dietaryPreferences.split(/[,|]/).filter(Boolean) };
  }

  const sort: Record<string, 1 | -1> = {};

  if (!sortBy) {
    sort.displayPriority = -1;
  } else if (sortBy === 'name') {
    sort.name = -1;
  }

  if (type) {
    query.type = type;
  }

  const ingredients = await Ingredient.find(query).sort(sort);

  return ingredients;
};

/*
 * @desc    Fetch a single ingredient
 * @route   GET /api/ingredients/:ingredientId
 * @access  Public
 */
export const getIngredient = async (ingredientId: string): Promise<IngredientDocument> => {
  const ingredient = await Ingredient.findById(ingredientId);

  if (!ingredient) {
    throw createHttpError.NotFound('Ingredient not found');
  }

  return ingredient;
};

/*
 * @desc    Create an ingredient
 * @route   POST /api/ingredients
 * @access  Private/Admin
 */
export const createIngredient = async (input: IngredientDto, images: UploadedImages): Promise<IngredientDocument> => {
  const { name, type, dietaryPreferences, shape, displayPriority } = input;

  if (!name || !type || (isBreadType(type) && !shape) || !displayPriority) {
    throw createHttpError.BadRequest('All fields are required');
  }

  const filenameBase = getTimeBasedFilename();

  await saveIngredientImages({
    images,
    type,
    areAllFieldsRequired: true,
    filenameBase,
  });

  try {
    const ingredient = await Ingredient.create({
      name,
      type,
      shape,
      dietaryPreferences,
      displayPriority: Number.parseInt(displayPriority, 10),
      imageBase: filenameBase,
    });

    return ingredient;
  } catch (error) {
    await removeAllIngredientImagesByImageBase(filenameBase);

    throw error;
  }
};

/*
 * @desc    Update an ingredient
 * @route   PUT /api/ingredients/:ingredientId
 * @access  Private/Admin
 */
export const updateIngredient = async (
  ingredientId: string,
  input: IngredientDto,
  images: UploadedImages,
): Promise<IngredientDocument> => {
  const { name, type, dietaryPreferences, shape, displayPriority } = input;

  const ingredient = await Ingredient.findById(ingredientId);

  if (!ingredient) {
    throw createHttpError.NotFound('Ingredient not found');
  }

  if (!name || !type || (isBreadType(type) && !shape) || !displayPriority) {
    throw createHttpError.BadRequest('Name and type are required fields');
  }

  if (ingredient.type !== type && (isBreadType(ingredient.type) || isBreadType(type))) {
    throw createHttpError.BadRequest(
      `Types can only be swapped between ${Object.values(TYPE)
        .filter((type) => !isBreadType(type))
        .join(', ')}`,
    );
  }

  if (Object.keys(images).length > 0) {
    const filenameBase = ingredient.imageBase;

    await saveIngredientImages({
      images,
      type,
      areAllFieldsRequired: false,
      filenameBase,
    });
  }

  ingredient.set({ name, type, shape, dietaryPreferences, displayPriority: Number.parseInt(displayPriority, 10) });

  const updatedIngredient = await ingredient.save();

  return updatedIngredient;
};

/*
 * @desc    Delete an ingredient
 * @route   DELETE /api/ingredients/:ingredientId
 * @access  Private/Admin
 */
export const deleteIngredient = async (ingredientId: string): Promise<IngredientDocument> => {
  const sandwichWithIngredient = await Sandwich.findOne({
    'ingredients.ingredientId': ingredientId,
  });

  if (sandwichWithIngredient) {
    throw createHttpError.BadRequest('Cannot delete ingredient, it is currently used in a sandwich');
  }

  const ingredient = await Ingredient.findByIdAndDelete(ingredientId);

  if (!ingredient) {
    throw createHttpError.NotFound('Ingredient not found');
  }

  /*
   * Clean up the orphaned image files — but only if no other ingredient still references the same
   * imageBase, so we never delete images out from under a sibling that shares the base.
   * (removeFilesInPath uses allSettled, so missing files are tolerated.)
   */
  const sharesImageBase = await Ingredient.exists({ imageBase: ingredient.imageBase, _id: { $ne: ingredient._id } });
  if (!sharesImageBase) {
    await removeAllIngredientImagesByImageBase(ingredient.imageBase);
  }

  return ingredient;
};
