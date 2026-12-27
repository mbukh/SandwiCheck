import { ROLE, type Role } from '../constants/usersConstants.ts';

/** Everybody can start a family, except a person who already belongs to one as a child. */
export const canManageFamily = ({ roles, parents }: { roles?: Role[]; parents?: unknown[] }): boolean =>
  Boolean(roles?.includes(ROLE.parent)) || !parents?.length;
