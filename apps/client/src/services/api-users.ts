import type { UpdateUserDto } from '@sandwicheck/shared';
import type { ApiResult } from '@/types/api';
import type { User } from '@/types/domain';
import { handleResponse } from '@/utils/api-utils';
import { createFetchApi } from '@/utils/fetch-api';
import { api, toResult } from './trpc.ts';

const uploads = createFetchApi(`${import.meta.env.VITE_API_SERVER}/api/v1/users`, {
  'Content-Type': 'application/json',
});

interface UpdateUserParams extends UpdateUserDto {
  file?: { imageBuffer?: Blob };
}

/** Update a user profile (private, self or parent). All other calls for users: `api.users`. */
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
  // Only a form can hold a picture, and only JSON can say "no preferences at all".
  if (!file?.imageBuffer) {
    const changes = {
      userId,
      name,
      email,
      role,
      dietaryPreferences,
      canChangeDiet,
      unlinkParentId,
      unlinkChildId,
      removeProfilePicture,
    };
    return await toResult(api.users.update.mutate(changes));
  }

  const formData = new FormData();

  if (name) formData.append('name', name);
  if (email) formData.append('email', email);
  if (role) formData.append('role', role);
  /*
   * Repeat the field once per value: the server delivers repeated keys as an array,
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

  return await handleResponse<User>(async () => uploads.put(`/${userId}`, formData));
};
