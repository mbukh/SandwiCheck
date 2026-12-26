import { ROLE, type Role } from '@sandwicheck/shared';
import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { canAccess } from '../authMiddleware.ts';

interface MockUser {
  _id: mongoose.Types.ObjectId;
  roles: string[];
  sandwiches: mongoose.Types.ObjectId[];
  children: mongoose.Types.ObjectId[];
}

const makeUser = (overrides: Partial<MockUser> = {}): MockUser => ({
  _id: new mongoose.Types.ObjectId(),
  roles: [ROLE.user],
  sandwiches: [],
  children: [],
  ...overrides,
});

const isAllowed = (roles: Role[], user: MockUser, resource: { userId?: string; sandwichId?: string }): boolean =>
  canAccess(user as never, roles, resource);

describe('canAccess', () => {
  it('allows a user to edit their OWN favorites (userId + sandwichId, own profile)', () => {
    const user = makeUser();
    const sandwichId = new mongoose.Types.ObjectId().toString();
    const allowed = isAllowed([ROLE.user], user, { userId: user._id.toString(), sandwichId });
    expect(allowed).toBe(true);
  });

  it('BLOCKS editing another user’s favorites even when the actor owns the sandwich (IDOR regression)', () => {
    const ownedSandwich = new mongoose.Types.ObjectId();
    const attacker = makeUser({ sandwiches: [ownedSandwich] });
    const victimId = new mongoose.Types.ObjectId().toString();
    const allowed = isAllowed([ROLE.user], attacker, { userId: victimId, sandwichId: ownedSandwich.toString() });
    expect(allowed).toBe(false);
  });

  it('allows the owner on a sandwich-scoped route (no userId)', () => {
    const ownedSandwich = new mongoose.Types.ObjectId();
    const owner = makeUser({ sandwiches: [ownedSandwich] });
    const allowed = isAllowed([ROLE.user], owner, { sandwichId: ownedSandwich.toString() });
    expect(allowed).toBe(true);
  });

  it('blocks a non-owner on a sandwich-scoped route', () => {
    const owner = makeUser({ sandwiches: [new mongoose.Types.ObjectId()] });
    const allowed = isAllowed([ROLE.user], owner, { sandwichId: new mongoose.Types.ObjectId().toString() });
    expect(allowed).toBe(false);
  });

  it('lets an admin bypass all checks', () => {
    const admin = makeUser({ roles: [ROLE.user, ROLE.admin] });
    const allowed = isAllowed([ROLE.admin], admin, { userId: new mongoose.Types.ObjectId().toString() });
    expect(allowed).toBe(true);
  });

  it('forbids a user lacking the required role', () => {
    const user = makeUser({ roles: [ROLE.user] });
    const allowed = isAllowed([ROLE.admin], user, {});
    expect(allowed).toBe(false);
  });

  it('allows a parent to act on their own child', () => {
    const childId = new mongoose.Types.ObjectId();
    const parent = makeUser({ roles: [ROLE.user, ROLE.parent], children: [childId] });
    const allowed = isAllowed([ROLE.user, ROLE.parent], parent, { userId: childId.toString() });
    expect(allowed).toBe(true);
  });

  it('forbids a parent from acting on an unrelated user', () => {
    const parent = makeUser({ roles: [ROLE.user, ROLE.parent], children: [new mongoose.Types.ObjectId()] });
    const allowed = isAllowed([ROLE.user, ROLE.parent], parent, { userId: new mongoose.Types.ObjectId().toString() });
    expect(allowed).toBe(false);
  });
});
