import type {
  ChangePasswordDto,
  ConfirmEmailData,
  ConfirmEmailDto,
  ForgotPasswordDto,
  LoginDto,
  SignupDto,
  SignupPendingData,
} from '@sandwicheck/shared';
import type { ApiResult } from '@/types/api';
import type { User } from '@/types/domain';
import { handleResponse } from '@/utils/api-utils';
import { createFetchApi } from '@/utils/fetch-api';

const api = createFetchApi(`${import.meta.env.VITE_API_SERVER}/api/v1/auth`, {
  'Content-Type': 'application/json',
});

/**
 * Authentication API Service
 *
 * Handles user registration, login, email confirmation and password management.
 * Who is using the app, and parents acting for children: `api.session`.
 *
 * Base URL: /api/v1/auth
 */

/** POST /signup — register a new user. Invites are redeemed on login only, never here. */
export const signup = async ({ email, password, name, role }: SignupDto): Promise<ApiResult<SignupPendingData>> => {
  return await handleResponse<SignupPendingData>(async () => {
    return api.post('/signup', { email, password, name, role });
  });
};

/** POST /login — log in with email/password (optionally redeeming a consented parent invite token). */
export const login = async ({ email, password, inviteToken, acceptInvite }: LoginDto): Promise<ApiResult<User>> => {
  return await handleResponse<User>(async () => {
    return api.post('/login', { email, password, inviteToken, acceptInvite });
  });
};

/** POST /logout — clear the session cookies. */
export const logout = async (): Promise<ApiResult> => {
  return await handleResponse(async () => {
    return api.post('/logout');
  });
};

/** POST /confirm-email/:token — confirm a user's email (after signup or an email change, also the account password). */
export const confirmEmail = async (token: string, password?: string): Promise<ApiResult<ConfirmEmailData>> => {
  return await handleResponse<ConfirmEmailData>(async () => {
    return api.post(`/confirm-email/${token}`, { password } satisfies ConfirmEmailDto);
  });
};

/** POST /resend-confirmation — resend the confirmation email. */
export const resendConfirmation = async (email: string): Promise<ApiResult> => {
  return await handleResponse(async () => {
    return api.post('/resend-confirmation', { email });
  });
};

/**
 * PUT /change-password — change the current user's password.
 * @public
 */
export const changePassword = async ({ oldPassword, newPassword }: ChangePasswordDto): Promise<ApiResult> => {
  return await handleResponse(async () => {
    return api.put('/change-password', { oldPassword, newPassword });
  });
};

/** POST /forgot-password — request a password-reset email. */
export const forgotPassword = async ({ email }: ForgotPasswordDto): Promise<ApiResult> => {
  return await handleResponse(async () => {
    return api.post('/forgot-password', { email });
  });
};

/** PUT /reset-password/:resetToken — set a new password using a reset token. */
export const resetPassword = async ({
  newPassword,
  resetToken,
}: {
  newPassword?: string;
  resetToken: string;
}): Promise<ApiResult> => {
  return await handleResponse(async () => {
    return api.put(`/reset-password/${resetToken}`, { newPassword });
  });
};
