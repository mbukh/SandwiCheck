import type { CreateSandwichDto } from '@sandwicheck/shared';
import { SANDWICH_CACHE_TIME_OUT_DAYS } from '@/constants/sandwich-constants';
import type { ApiResult } from '@/types/api';
import type { BuilderSandwich, Sandwich } from '@/types/domain';
import { log } from '@/utils/log';
import { readJsonFromStorage } from '@/utils/storage-utils';
import { timeDifference } from '@/utils/utils';
import { api, refreshSandwichLists, toResult } from './trpc.ts';

/** Save a new sandwich of the current user. */
export const createSandwich = async (sandwich: BuilderSandwich): Promise<ApiResult<Sandwich>> => {
  const result = await toResult(api.sandwiches.create.mutate(buildSandwichPayload(sandwich)));
  if (result.success) refreshSandwichLists();
  return result;
};

/** Read the in-progress builder sandwich from cache, or null if expired/missing. */
export const readSandwichFromCache = (): BuilderSandwich | null => {
  log('🥪 💾 Reading sandwich from cache');

  const sandwich = readJsonFromStorage<BuilderSandwich>('sandwich');
  const cachedAt = readJsonFromStorage<number>('sandwich-cachedAt');

  if (!sandwich || cachedAt === null) {
    return null;
  }

  const now = Date.now();
  // A future cachedAt (corrupt/forged timestamp, or a clock moved backward) is stale, not eternally fresh.
  const cacheExpired = cachedAt > now || timeDifference(cachedAt, now).days > SANDWICH_CACHE_TIME_OUT_DAYS;

  if (cacheExpired) {
    return null;
  }

  log('🥪 ⏰ Sandwich cache timeout is set to', SANDWICH_CACHE_TIME_OUT_DAYS, 'days');

  return sandwich;
};

/** Persist the in-progress builder sandwich to cache. */
export const updateSandwichInCache = (sandwich: BuilderSandwich): void => {
  log('Writing sandwich to cache');

  localStorage.setItem('sandwich', JSON.stringify(sandwich));
  localStorage.setItem('sandwich-cachedAt', JSON.stringify(Date.now()));
};

/** Remove the in-progress builder sandwich from cache. */
export const deleteSandwichFromCache = (): void => {
  log('Removing sandwich from cache');

  localStorage.removeItem('sandwich');
  // Remove the companion timestamp too, so it doesn't linger as orphaned storage.
  localStorage.removeItem('sandwich-cachedAt');
};

/** Normalize builder state into the API create/update payload. */
const buildSandwichPayload = (sandwich: BuilderSandwich): CreateSandwichDto => {
  const normalizedName = typeof sandwich.name === 'string' ? sandwich.name.trim() : sandwich.name;
  const normalizedComment =
    typeof sandwich.comment === 'string' && sandwich.comment.trim().length > 0 ? sandwich.comment.trim() : undefined;

  const normalizedIngredients = Array.isArray(sandwich.ingredients)
    ? sandwich.ingredients
        .filter((ingredient) => !ingredient.unconfirmed) // Filter out unconfirmed layers before saving
        .map(({ ingredientId, id, portion }) => ({
          ingredientId: ingredientId ?? id,
          portion,
        }))
    : [];

  return {
    name: normalizedName,
    comment: normalizedComment,
    ingredients: normalizedIngredients,
  };
};
