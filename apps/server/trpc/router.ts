import {
  createChildSchema,
  type CreateInviteData,
  type DayMenuItem,
  googleLoginSchema,
  type Ingredient,
  ingredientFilterSchema,
  loginChildSchema,
  ROLE,
  type Sandwich,
  sandwichFilterSchema,
  sandwichSchema,
  type Session,
  updateUserSchema,
  type User,
  weekMenuItemSchema,
} from '@sandwicheck/shared';
import * as v from 'valibot';
import {
  createChildUser,
  createInvite,
  getSession,
  loginChildUser,
  switchToParent,
} from '#controllers/authChildController.ts';
import { startGoogleLogin } from '#controllers/googleLoginController.ts';
import { deleteIngredient, getIngredient, getIngredients } from '#controllers/ingredientsController.ts';
import {
  createSandwich,
  deleteSandwich,
  getSandwich,
  getSandwiches,
  updateSandwich,
  voteForSandwich,
} from '#controllers/sandwichesController.ts';
import { deleteUser, getUser, getUsers, updateUser } from '#controllers/usersController.ts';
import { addSandwichToWeekMenu, removeSandwichFromWeekMenu } from '#controllers/userWeekMenuController.ts';
import { getGoogleSettings } from '#utils/google.ts';
import {
  as,
  idOf,
  ownSandwichProcedure,
  ownUserProcedure,
  publicProcedure,
  roleProcedure,
  router,
  userProcedure,
} from './init.ts';

/** Database documents turn themselves into this shape when they are sent as JSON. */
const sent = <T>(documents: unknown): T => documents as T;

const daySchema = v.object({ day: v.string() });

/** Uploads of pictures are not here: they are forms, and stay normal routes. */
export const appRouter = router({
  ingredients: router({
    list: publicProcedure
      .input(as(ingredientFilterSchema))
      .query(async ({ input }) => sent<Ingredient[]>(await getIngredients(input))),
    byId: publicProcedure
      .input(idOf('ingredientId'))
      .query(async ({ input }) => sent<Ingredient>(await getIngredient(input.ingredientId))),
    remove: roleProcedure(ROLE.admin)
      .input(idOf('ingredientId'))
      .mutation(async ({ input }) => sent<Ingredient>(await deleteIngredient(input.ingredientId))),
  }),

  sandwiches: router({
    list: publicProcedure
      .input(as(sandwichFilterSchema))
      .query(async ({ input }) => sent<Sandwich[]>(await getSandwiches(input))),
    byId: publicProcedure
      .input(idOf('sandwichId'))
      .query(async ({ input }) => sent<Sandwich>(await getSandwich(input.sandwichId))),
    create: userProcedure
      .input(as(sandwichSchema))
      .mutation(async ({ ctx, input }) => sent<Sandwich>(await createSandwich(ctx.actor.user, input))),
    update: ownSandwichProcedure(ROLE.user)
      .input(as(sandwichSchema))
      .mutation(async ({ input }) => sent<Sandwich>(await updateSandwich(input.sandwichId, input))),
    remove: ownSandwichProcedure(ROLE.user).mutation(({ input }) => deleteSandwich(input.sandwichId)),
    vote: userProcedure
      .input(idOf('sandwichId'))
      .mutation(async ({ ctx, input }) =>
        sent<Sandwich | null>(await voteForSandwich(ctx.actor.user, input.sandwichId)),
      ),
  }),

  users: router({
    list: roleProcedure(ROLE.admin).query(async () => sent<User[]>(await getUsers())),
    current: userProcedure.query(async ({ ctx }) => sent<User>(await getUser(ctx.actor.user.id))),
    byId: ownUserProcedure(ROLE.user, ROLE.parent).query(async ({ input }) => sent<User>(await getUser(input.userId))),
    update: ownUserProcedure(ROLE.user, ROLE.parent)
      .input(as(updateUserSchema))
      .mutation(async ({ ctx, input }) => sent<User>(await updateUser(ctx.actor, input.userId, input))),
    remove: ownUserProcedure(ROLE.user).mutation(({ input }) => deleteUser(input.userId)),
    addToWeekMenu: ownUserProcedure(ROLE.user, ROLE.parent)
      .input(as(daySchema))
      .input(as(weekMenuItemSchema))
      .mutation(async ({ input }) => sent<DayMenuItem[]>(await addSandwichToWeekMenu(input.userId, input.day, input))),
    removeFromWeekMenu: ownUserProcedure(ROLE.user, ROLE.parent)
      .input(as(daySchema))
      .input(as(weekMenuItemSchema))
      .mutation(async ({ input }) =>
        sent<DayMenuItem[]>(await removeSandwichFromWeekMenu(input.userId, input.day, input)),
      ),
  }),

  /** Who is using the app: a person, or a parent as one of their children. */
  session: router({
    canUseGoogle: publicProcedure.query(() => Boolean(getGoogleSettings())),
    startGoogleLogin: publicProcedure
      .input(as(googleLoginSchema))
      .mutation(({ ctx, input }) => ({ url: startGoogleLogin(ctx.c, input) })),
    get: userProcedure.query(async ({ ctx }) => sent<Session>(await getSession(ctx.actor))),
    createChild: userProcedure
      .input(as(createChildSchema))
      .mutation(async ({ ctx, input }) => sent<User>(await createChildUser(ctx.actor.user, input))),
    createInvite: userProcedure.mutation(({ ctx }): Promise<CreateInviteData> => createInvite(ctx.actor.user)),
    loginChild: roleProcedure(ROLE.parent)
      .input(as(loginChildSchema))
      .mutation(async ({ ctx, input }) => sent<User>(await loginChildUser(ctx.actor, input))),
    switchToParent: roleProcedure(ROLE.child).mutation(async ({ ctx }) => sent<User>(await switchToParent(ctx.actor))),
  }),
});

/** The client gets the types of all calls from this. */
export type AppRouter = typeof appRouter;
