import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isBreadType } from '@sandwicheck/shared';
import type mongoose from 'mongoose';
import sharp from 'sharp';
import { INGREDIENTS_DIR, SANDWICHES_DIR } from '#config/dir.ts';
import type { IIngredient } from '#models/IngredientModel.ts';
import Ingredient from '#models/IngredientModel.ts';
import type { IIngredientWithPortion } from '#models/SandwichModel.ts';

type SandwichLayerIngredient = Pick<IIngredient, 'imageBase' | 'type' | 'shape'> & {
  _id: mongoose.Types.ObjectId;
  portion?: string;
};

export const generateSandwichImage = async (ingredientsWithPortions: IIngredientWithPortion[]): Promise<string> => {
  const ingredients = await fillIngredientsData(ingredientsWithPortions);

  if (!ingredients || ingredients.length === 0) {
    throw new Error('No ingredients provided for sandwich image generation');
  }

  if (!ingredients[0] || !ingredients[0].shape) {
    throw new Error('First ingredient (bread) must have a shape property');
  }

  const shape = ingredients[0].shape;

  // The same layers share one picture. Hashed, because the names of many layers do not fit into a file name.
  const layers = ingredients.map((item) => `${item.imageBase}${item.shape || `${shape}_${item.portion}`}`).join('_');
  const fileName = `${createHash('sha256').update(layers).digest('hex')}.${process.env.INGREDIENTS_IMAGE_EXTENSION}`;

  const outputPath = path.join(SANDWICHES_DIR, fileName);

  if (await fileExists(outputPath)) {
    return fileName;
  }

  // Process the ingredients
  const [bread, ...otherIngredients] = ingredients;

  const breadImageFile = path.join(
    INGREDIENTS_DIR,
    `${bread.imageBase}_sliced.${process.env.INGREDIENTS_IMAGE_EXTENSION}`,
  );

  const breadImage = sharp(breadImageFile);

  const otherIngredientsImages = await Promise.all(
    otherIngredients.map(async (ingredient) => await generateSandwichLayer(shape, ingredient)),
  );

  // Composite and save the image
  await breadImage
    .composite(
      otherIngredientsImages.map((ingredientImage) => ({
        input: ingredientImage,
      })),
    )
    .toFile(outputPath);

  return fileName;
};

// UTILS

async function fillIngredientsData(
  ingredientsWithPortions: IIngredientWithPortion[],
): Promise<SandwichLayerIngredient[]> {
  // Get the ingredientIds from the input array
  const ingredientIds = ingredientsWithPortions.map((item) => item.ingredientId);

  // Find the ingredients with the given ingredientIds and select the required fields
  const ingredients = await Ingredient.find({ _id: { $in: ingredientIds } })
    .select('_id imageBase type shape')
    .lean<SandwichLayerIngredient[]>();

  // Create a map of ingredientId to ingredient for easier lookup
  const ingredientsMap = new Map(ingredients.map((item) => [item._id.toString(), item]));

  // Map the original array to the fetched documents, preserving the original order and adding the portion field
  const result = ingredientsWithPortions.map((item) => {
    // Convert ingredientId to string for map lookup (map uses string keys)
    const ingredient = ingredientsMap.get(item.ingredientId.toString());
    if (!ingredient) {
      throw new Error(`Ingredient with ID ${item.ingredientId} not found in database`);
    }
    // A copy: the same ingredient can be in more than one layer, each with its own portion.
    return ingredient.shape ? ingredient : { ...ingredient, portion: item.portion };
  });

  return result;
}

async function generateSandwichLayer(shape: string, ingredient: SandwichLayerIngredient): Promise<Buffer> {
  const { imageBase, type, portion } = ingredient;
  const suffix = isBreadType(type) ? '_sliced' : `_${shape}_${portion}`;

  const imageFile = path.join(INGREDIENTS_DIR, `${imageBase}${suffix}.${process.env.INGREDIENTS_IMAGE_EXTENSION}`);

  return await sharp(imageFile).toBuffer();
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return false;
    } else {
      throw error;
    }
  }
}
