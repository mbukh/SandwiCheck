import type { UpdateUserDto } from '@sandwicheck/shared';
import type { ApiResult } from '@/types/api';
import type { DayMenuItem, User } from '@/types/domain';
import { handleResponse } from '@/utils/api-utils';
import { createFetchApi } from '@/utils/fetch-api';

const api = createFetchApi(`${import.meta.env.VITE_API_SERVER}/api/v1/users`, {
  'Content-Type': 'application/json',
});

interface UpdateUserParams extends UpdateUserDto {
  file?: { imageBuffer?: Blob };
}

/**
 * Users API Service
 *
 * Implements all user management endpoints from the server API: profiles,
 * week menus, and user relationships. (Favoriting is owned by the vote endpoint
 * in api-sandwiches.ts — voting a sandwich adds it to the user's favorites.)
 *
 * Base URL: /api/v1/users
 */

/**
 * GET /current — the authenticated user.
 * @public
 */
export const fetchCurrentUser = async (): Promise<ApiResult<User>> => {
  return await handleResponse<User>(async () => api.get(`/current`));
};

/** GET /:userId — a user by id (private, self or parent). */
export const fetchUserById = async (userId: string): Promise<ApiResult<User>> => {
  return await handleResponse<User>(async () => api.get(`/${userId}`));
};

/** PUT /:userId — update a user profile (private, self or parent). */
export const updateUserById = async (
  userId: string,
  {
    name,
    email,
    role,
    dietaryPreferences,
    canChangeDiet,
    unlinkParentId,
    unlinkChildId,
    removeProfilePicture,
    file,
  }: UpdateUserParams,
): Promise<ApiResult<User>> => {
  // JSON can also say "no preferences at all", which a form has no way to send.
  if (!file?.imageBuffer) {
    const changes = {
      name,
      email,
      role,
      dietaryPreferences,
      canChangeDiet,
      unlinkParentId,
      unlinkChildId,
      removeProfilePicture,
    };
    return await handleResponse<User>(async () => api.put(`/${userId}`, changes));
  }

  const formData = new FormData();

  if (name) formData.append('name', name);
  if (email) formData.append('email', email);
  if (role) formData.append('role', role);
  /*
   * Repeat the field once per value: multer/multipart delivers repeated keys as an array,
   * which the server stores into the [String] enum. String(array) sent one bogus "a,b" value.
   */
  if (dietaryPreferences) {
    for (const preference of dietaryPreferences) {
      formData.append('dietaryPreferences', preference);
    }
  }
  if (canChangeDiet !== undefined) formData.append('canChangeDiet', String(canChangeDiet));
  if (unlinkParentId) formData.append('unlinkParentId', unlinkParentId);
  if (unlinkChildId) formData.append('unlinkChildId', unlinkChildId);
  if (removeProfilePicture) formData.append('removeProfilePicture', String(removeProfilePicture));
  // Field name must match upload.single('profilePicture') on the server, or the file is dropped.
  formData.append('profilePicture', file.imageBuffer, 'profile-picture.png');

  return await handleResponse<User>(async () => api.put(`/${userId}`, formData));
};

/**
 * GET / — all users (admin only).
 * @public
 */
export const fetchUsers = async (): Promise<ApiResult<User[]>> => {
  return await handleResponse<User[]>(async () => api.get('/'));
};

/**
 * PUT /:userId/week-menu/:day — add a sandwich to a day's menu (private).
 * @public
 */
export const addSandwichToWeekMenu = async ({
  userId,
  day,
  sandwichId,
}: {
  userId: string;
  day: string;
  sandwichId: string;
}): Promise<ApiResult<DayMenuItem[]>> => {
  return await handleResponse<DayMenuItem[]>(async () => api.put(`/${userId}/week-menu/${day}`, { sandwichId }));
};

/** DELETE /:userId/week-menu/:day — remove a sandwich from a day's menu (private). */
export const removeSandwichFromWeekMenu = async ({
  userId,
  day,
  sandwichId,
}: {
  userId: string;
  day: string;
  sandwichId: string;
}): Promise<ApiResult<DayMenuItem[]>> => {
  // The server requires sandwichId in the request body (which sandwich to pull from the day).
  return await handleResponse<DayMenuItem[]>(async () => api.delete(`/${userId}/week-menu/${day}`, { sandwichId }));
};

/**
 * DELETE /:userId — delete a user account (private, self).
 * @public
 */
export const deleteUserById = async (userId: string): Promise<ApiResult> => {
  return await handleResponse(async () => api.delete(`/${userId}`));
};
