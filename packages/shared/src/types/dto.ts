/**
 * Request-body DTOs (Data Transfer Objects), derived from the schemas the server checks them with,
 * and response payloads of the auth endpoints. The client constructs exactly these payloads.
 */
import type { InferOutput } from 'valibot';
import type {
  changePasswordSchema,
  confirmEmailSchema,
  createChildSchema,
  emailSchema,
  googleLoginSchema,
  ingredientFilterSchema,
  ingredientSchema,
  loginChildSchema,
  loginSchema,
  resetPasswordSchema,
  sandwichFilterSchema,
  sandwichSchema,
  signupSchema,
  updateUserSchema,
  weekMenuItemSchema,
} from '../schemas/requests.ts';

// ==== Auth ==== //

export type SignupDto = InferOutput<typeof signupSchema>;
export type LoginDto = InferOutput<typeof loginSchema>;
export type ConfirmEmailDto = InferOutput<typeof confirmEmailSchema>;
export type ChangePasswordDto = InferOutput<typeof changePasswordSchema>;
export type GoogleLoginDto = InferOutput<typeof googleLoginSchema>;

export type ForgotPasswordDto = InferOutput<typeof emailSchema>;
export type ResetPasswordDto = InferOutput<typeof resetPasswordSchema>;
export type ResendConfirmationDto = InferOutput<typeof emailSchema>;

/** Response payload for POST /auth/confirm-email/:token: the confirmed address. */
export interface ConfirmEmailData {
  email: string;
}

/** Response payload for POST /auth/create-invite. */
export interface CreateInviteData {
  token: string;
}

/**
 * Response payload for a pending (email-confirmation-required) signup. Returned identically
 * whether the account was just created, an unconfirmed account was refreshed, or the email
 * already belongs to a confirmed account — so the endpoint never reveals which case occurred.
 */
export interface SignupPendingData {
  requiresEmailConfirmation: true;
}

// ==== Child accounts ==== //

export type CreateChildDto = InferOutput<typeof createChildSchema>;
export type LoginChildDto = InferOutput<typeof loginChildSchema>;

// ==== Users ==== //

export type UpdateUserDto = InferOutput<typeof updateUserSchema>;

// ==== Ingredients ==== //

export type IngredientFilterDto = InferOutput<typeof ingredientFilterSchema>;
export type IngredientDto = InferOutput<typeof ingredientSchema>;

// ==== Sandwiches ==== //

export type SandwichFilterDto = InferOutput<typeof sandwichFilterSchema>;
export type CreateSandwichDto = InferOutput<typeof sandwichSchema>;
export type UpdateSandwichDto = CreateSandwichDto;

// ==== Week menu ==== //

export type WeekMenuItemDto = InferOutput<typeof weekMenuItemSchema>;
