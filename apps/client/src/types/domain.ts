import type { DietaryPreference, Ingredient, Portion, Sandwich, User } from '@sandwicheck/shared';

export type { DayMenuItem, Ingredient, Sandwich, Session, User } from '@sandwicheck/shared';

/**
 * A sandwich layer in the builder: a hydrated ingredient plus its portion and
 * per-instance metadata. `ingredientId` mirrors the server's stored reference
 * for layers that arrive un-hydrated from a payload.
 */
export interface SandwichLayer extends Ingredient {
  portion?: Portion;
  layerInstanceId?: string;
  unconfirmed?: boolean;
  ingredientId?: string;
}

/** A Sandwich whose layers have been hydrated with their full catalog data. */
export type HydratedSandwich = Omit<Sandwich, 'ingredients'> & { ingredients: SandwichLayer[] };

/** The current (possibly logged-out) user; an empty object means "no session". */
export type CurrentUser = Partial<User>;

/** Mutable sandwich-builder state held by the reducer. */
export interface BuilderSandwich {
  name: string;
  ingredients: SandwichLayer[];
  comment?: string;
  id?: string;
  authorName?: string;
  authorId?: string;
  image?: string;
  votesCount?: number;
  dietaryPreferences?: DietaryPreference[];
  createdAt?: string;
  updatedAt?: string;
}
