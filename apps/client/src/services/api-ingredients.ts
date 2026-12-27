import type { DietaryPreference } from '@sandwicheck/shared';
import { INGREDIENTS_CACHE_TIME_OUT_MINS } from '@/constants/ingredients-constants';
import type { ApiResult } from '@/types/api';
import type { Ingredient } from '@/types/domain';
import { handleResponse } from '@/utils/api-utils';
import { createFetchApi } from '@/utils/fetch-api';
import { trpc } from './trpc.ts';

const api = createFetchApi(`${import.meta.env.VITE_API_SERVER}/api/v1/ingredients`, {
  'Content-Type': 'application/json',
});

/**
 * Always the FULL catalog: it must stay unfiltered so hydrating other users' sandwiches
 * (and copying them) never drops layers that fall outside the viewer's diet.
 */
export const ingredientsQuery = trpc.ingredients.list.queryOptions(
  {},
  { staleTime: INGREDIENTS_CACHE_TIME_OUT_MINS * 60_000 },
);

interface IngredientFormData {
  name?: string;
  type?: string;
  dietaryPreferences?: string;
  shape?: string;
  displayPriority?: number | string;
  files?: Record<string, File | Blob | undefined>;
}

export function filterIngredientsByDietaryPreferences(
  ingredients: Ingredient[],
  dietaryPreferences: DietaryPreference[],
): Ingredient[] {
  if (dietaryPreferences.length === 0) {
    return ingredients;
  }

  return ingredients.filter((ingredient) =>
    dietaryPreferences.every((preference) => ingredient.dietaryPreferences.includes(preference)),
  );
}

// Uploads are forms with pictures, which tRPC does not take here. All other calls: `trpc.ingredients`.

/**
 * POST / — create an ingredient (admin only).
 * @public
 */
export const createIngredient = async (ingredientData: IngredientFormData): Promise<ApiResult<Ingredient>> => {
  const formData = new FormData();

  if (ingredientData.name) formData.append('name', ingredientData.name);
  if (ingredientData.type) formData.append('type', ingredientData.type);
  if (ingredientData.dietaryPreferences) formData.append('dietaryPreferences', ingredientData.dietaryPreferences);
  if (ingredientData.shape) formData.append('shape', ingredientData.shape);
  if (ingredientData.displayPriority) formData.append('displayPriority', String(ingredientData.displayPriority));

  if (ingredientData.files) {
    for (const fieldName of Object.keys(ingredientData.files)) {
      const file = ingredientData.files[fieldName];
      if (file) {
        formData.append(fieldName, file);
      }
    }
  }

  return await handleResponse<Ingredient>(async () => api.post('/', formData));
};

/**
 * PUT /:ingredientId — update an ingredient (admin only).
 * @public
 */
export const updateIngredient = async (
  ingredientId: string,
  ingredientData: IngredientFormData,
): Promise<ApiResult<Ingredient>> => {
  const formData = new FormData();

  if (ingredientData.name) formData.append('name', ingredientData.name);
  if (ingredientData.type) formData.append('type', ingredientData.type);
  if (ingredientData.dietaryPreferences) formData.append('dietaryPreferences', ingredientData.dietaryPreferences);
  if (ingredientData.shape) formData.append('shape', ingredientData.shape);
  if (ingredientData.displayPriority) formData.append('displayPriority', String(ingredientData.displayPriority));

  if (ingredientData.files) {
    for (const fieldName of Object.keys(ingredientData.files)) {
      const file = ingredientData.files[fieldName];
      if (file) {
        formData.append(fieldName, file);
      }
    }
  }

  return await handleResponse<Ingredient>(async () => api.put(`/${ingredientId}`, formData));
};
