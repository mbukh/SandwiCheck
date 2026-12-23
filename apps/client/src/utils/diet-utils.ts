import { DIETARY_PREFERENCE, type DietaryPreference } from '@sandwicheck/shared';
import type { Ingredient } from '@/types/domain';
import { capitalizeFirst } from './utils';

/** Diets a person can follow. The other preferences (meat, dairy, fish) only say what a product is made of. */
export const DIETS = [
  DIETARY_PREFERENCE.vegetarian,
  DIETARY_PREFERENCE.vegan,
  DIETARY_PREFERENCE.kosher,
  DIETARY_PREFERENCE.halal,
] as const;

export type Diet = (typeof DIETS)[number];

/** The diets among the stored preferences of a user. */
export const getDiets = (preferences: readonly DietaryPreference[] = []): Diet[] =>
  DIETS.filter((diet) => preferences.includes(diet));

export const formatDiets = (diets: readonly Diet[]): string =>
  diets
    // Vegan food is vegetarian anyway.
    .filter((diet) => diet !== DIETARY_PREFERENCE.vegetarian || !diets.includes(DIETARY_PREFERENCE.vegan))
    .map((diet) => capitalizeFirst(diet))
    .join(', ');

export const doesFitDiets = (ingredient: Ingredient, diets: readonly Diet[]): boolean =>
  // A layer from an old cache may lack its preferences.
  diets.every((diet) => ingredient.dietaryPreferences?.includes(diet));
