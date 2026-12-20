import type { ApiErrorResponse, DietaryPreference } from '@sandwicheck/shared';
import { INGREDIENTS_CACHE_TIME_OUT_MINS } from '@/constants/ingredients-constants';
import type { ApiResult } from '@/types/api';
import type { Ingredient } from '@/types/domain';
import { handleResponse } from '@/utils/api-utils';
import { createFetchApi } from '@/utils/fetch-api';
import { log, logResponse } from '@/utils/log';
import { readJsonFromStorage } from '@/utils/storage-utils';
import { timeDifference } from '@/utils/utils';

const api = createFetchApi(`${import.meta.env.VITE_API_SERVER}/api/v1/ingredients`, {
  'Content-Type': 'application/json',
});

interface IngredientFilters {
  dietaryPreferences?: DietaryPreference[];
  type?: string;
  sortBy?: string;
}

/**
 * Ingredients API Service
 *
 * Reads ingredients from the server API, with client caching.
 *
 * Base URL: /api/v1/ingredients
 */

const fetchIngredients = async ({
  dietaryPreferences,
  type,
  sortBy,
}: IngredientFilters): Promise<ApiResult<Ingredient[]>> => {
  return await handleResponse<Ingredient[]>(async () => api.get('/', { params: { dietaryPreferences, type, sortBy } }));
};

/** GET / — all ingredients, with dietary filtering and client-side caching. */
export const getAllIngredients = async ({
  dietaryPreferences = [],
}: { dietaryPreferences?: DietaryPreference[] } = {}): Promise<{
  data: Ingredient[];
  error?: ApiErrorResponse['error'];
}> => {
  let ingredients = readIngredientsFromCache();
  if (ingredients) {
    log('📝 💾 Read ingredients from cache', ingredients);
    log('📝 ⏰ Ingredients cache timeout is set to', INGREDIENTS_CACHE_TIME_OUT_MINS, 'minutes.');
  } else {
    const res = await fetchIngredients({});
    logResponse('📝 Fetch ingredients', res);

    if (res.data) {
      ingredients = res.data;

      localStorage.setItem('ingredients', JSON.stringify(ingredients));
      localStorage.setItem('ingredients-cachedAt', JSON.stringify(Date.now()));
    } else {
      // Report the failure instead of masquerading as an empty catalog (dead builder + Randomize).
      return { data: [], error: res.error };
    }
  }

  if (dietaryPreferences && dietaryPreferences.length > 0) {
    ingredients = filterIngredientsByDietaryPreferences(ingredients, dietaryPreferences);
  }

  return { data: ingredients };
};

// UTILS //

function readIngredientsFromCache(): Ingredient[] | null {
  const ingredients = readJsonFromStorage<Ingredient[]>('ingredients');
  const cachedAt = readJsonFromStorage<number>('ingredients-cachedAt');

  if (!ingredients || cachedAt === null) return null;

  const now = Date.now();
  // A future cachedAt (corrupt/forged timestamp, or a clock moved backward) is stale, not eternally fresh.
  const cacheExpired = cachedAt > now || timeDifference(cachedAt, now).minutes > INGREDIENTS_CACHE_TIME_OUT_MINS;

  if (cacheExpired) return null;

  return ingredients;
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
