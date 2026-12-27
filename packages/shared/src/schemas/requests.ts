/**
 * Request schemas: the only shapes the server lets in from untrusted input.
 *
 * They check types, so a database operator like `{ "$ne": 1 }` or an array never reaches a query, and drop unknown
 * fields. Rules with a message of their own (lengths, required fields, allowed roles) stay in the controllers and
 * models. The request types of the client are derived from these schemas.
 */
import * as v from 'valibot';
import type { DietaryPreference, IngredientType, Shape } from '../constants/ingredientsConstants.ts';

const isText = (value: unknown): boolean => typeof value === 'string';

const text = v.optional(v.string());

// A form sends every value as text, JSON sends real booleans.
const flag = v.optional(
  v.union([
    v.boolean(),
    v.pipe(
      v.picklist(['true', 'false']),
      v.transform((value) => value === 'true'),
    ),
  ]),
);

// Unknown diets, types and shapes are refused by the models, with their own message.
const diet = v.custom<DietaryPreference>(isText);

// A form sends a single one as plain text.
const diets = v.optional(
  v.union([
    v.array(diet),
    v.pipe(
      diet,
      v.transform((value) => [value]),
    ),
  ]),
);

// ==== Auth ==== //

export const signupSchema = v.object({ name: text, email: text, password: text });

export const loginSchema = v.object({
  email: text,
  password: text,
  /** Parent invite token; links the account to the inviting parent on login. */
  inviteToken: text,
  /**
   * Explicit consent to redeem `inviteToken` and be linked as a dependent. The server only
   * redeems the token when this is `true`, so a victim logging in through an attacker's invite
   * link is never silently attached to the attacker's account.
   */
  acceptInvite: v.optional(v.boolean()),
});

/** Before leaving for Google. The invite counts as at login. */
export const googleLoginSchema = v.object({
  inviteToken: text,
  acceptInvite: v.optional(v.boolean()),
  returnTo: text,
});

/** Body for POST /auth/confirm-email/:token. Required after signup or an email change. */
export const confirmEmailSchema = v.object({ password: text });

export const changePasswordSchema = v.object({ oldPassword: text, newPassword: text });

export const resetPasswordSchema = v.object({ newPassword: text });

/** Body for forgot-password and resend-confirmation. */
export const emailSchema = v.object({ email: text });

// ==== Child accounts ==== //

export const createChildSchema = v.object({ name: text });

export const loginChildSchema = v.object({ childId: text });

// ==== Users ==== //

export const updateUserSchema = v.object({
  name: text,
  email: text,
  role: text,
  dietaryPreferences: diets,
  /** Only a parent may set it. Without it a child who has a parent cannot change their own diet. */
  canChangeDiet: flag,
  removeProfilePicture: flag,
  unlinkParentId: text,
  unlinkChildId: text,
});

// ==== Ingredients ==== //

export const ingredientFilterSchema = v.object({ dietaryPreferences: text, type: text, sortBy: text });

export const ingredientSchema = v.object({
  name: text,
  type: v.optional(v.custom<IngredientType>(isText)),
  shape: v.optional(v.custom<Shape>(isText)),
  dietaryPreferences: diets,
  displayPriority: text,
});

// ==== Sandwiches ==== //

export const sandwichFilterSchema = v.object({
  dietaryPreferences: text,
  ingredients: text,
  sortBy: text,
  page: text,
  limit: text,
});

// A sandwich copied from the database can hold empty values.
const emptyOrText = v.nullish(v.string());

export const sandwichSchema = v.object({
  name: text,
  ingredients: v.optional(
    v.array(
      // The id may arrive under several keys.
      v.object({ ingredientId: emptyOrText, id: emptyOrText, _id: emptyOrText, portion: emptyOrText }),
    ),
  ),
  comment: emptyOrText,
});

// ==== Week menu ==== //

export const weekMenuItemSchema = v.object({ sandwichId: text });
