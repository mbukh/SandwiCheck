/* eslint-disable @typescript-eslint/explicit-function-return-type -- tRPC works out the types of procedures. */
import type { ApiErrorResponse, Role } from '@sandwicheck/shared';
import { type AnyRouter, initTRPC, type TRPCError } from '@trpc/server';
import { fetchRequestHandler } from '@trpc/server/adapters/fetch';
import { getHTTPStatusCodeFromError } from '@trpc/server/http';
import type { Context, Handler } from 'hono';
import createHttpError from 'http-errors';
import * as v from 'valibot';
import { authenticate, canAccess } from '#middleware/authMiddleware.ts';
import { logError, toPublicError } from '#middleware/errorHandler.ts';
import type { AppEnv } from '#types/app.ts';
import { parseInput, requireJson } from '#utils/requestInput.ts';

type PublicError = ApiErrorResponse['error'];

const getPublicError = (error: TRPCError): PublicError => {
  // An error of our own code, which tRPC wrapped.
  if (error.cause && (createHttpError.isHttpError(error.cause) || error.code === 'INTERNAL_SERVER_ERROR')) {
    return toPublicError(error.cause);
  }
  const status = getHTTPStatusCodeFromError(error);
  // With a cause it is input that tRPC could not read: do not repeat what the parser said about it.
  return toPublicError(createHttpError(status, error.cause ? 'Invalid request' : error.message));
};

const t = initTRPC.context<{ c: Context<AppEnv> }>().create({
  isDev: false,
  errorFormatter: ({ shape, error }) => {
    const data = getPublicError(error);
    return { code: shape.code, message: data.message, data };
  },
});

export const router = t.router;

/** Anyone may call it. */
export const publicProcedure = t.procedure;

/** Any user who is logged in. */
export const userProcedure = t.procedure.use(async ({ ctx, next }) => {
  const actor = await authenticate(ctx.c);
  ctx.c.set('actor', actor);
  return next({ ctx: { actor } });
});

/** Checks the input of a procedure with the same schemas and messages as the REST routes. */
export const as =
  <TSchema extends v.GenericSchema>(schema: TSchema) =>
  (value: unknown): v.InferOutput<TSchema> =>
    parseInput(schema, value);

const id = v.pipe(v.string(), v.nonEmpty());
export const idOf = <TName extends string>(name: TName) => as(v.object({ [name]: id } as Record<TName, typeof id>));

const assertAccess = (isAllowed: boolean): void => {
  if (!isAllowed) {
    throw createHttpError.Forbidden('Not authorized to access this resource');
  }
};

/** A user with one of these roles. */
export const roleProcedure = (...roles: Role[]) =>
  userProcedure.use(({ ctx, next }) => {
    assertAccess(canAccess(ctx.actor.user, roles, {}));
    return next();
  });

/** The user that `userId` names, and those of the roles who may act for them. */
export const ownUserProcedure = (...roles: Role[]) =>
  userProcedure.input(idOf('userId')).use(({ ctx, input, next }) => {
    assertAccess(canAccess(ctx.actor.user, roles, input));
    return next();
  });

/** The author of the sandwich that `sandwichId` names. */
export const ownSandwichProcedure = (...roles: Role[]) =>
  userProcedure.input(idOf('sandwichId')).use(({ ctx, input, next }) => {
    assertAccess(canAccess(ctx.actor.user, roles, input));
    return next();
  });

/** Answer a request to a tRPC router. */
export const handleTrpc =
  (endpoint: string, appRouter: AnyRouter): Handler<AppEnv> =>
  (c) => {
    // Also keeps out forms, which `limitRequestBody` lets through at any size.
    if (c.req.method !== 'GET') requireJson(c);

    return fetchRequestHandler({
      endpoint,
      router: appRouter,
      req: c.req.raw,
      createContext: () => ({ c }),
      // One call per request, or a single request could try many passwords past the limits.
      allowBatching: false,
      onError: ({ error }) => logError(error.cause ?? error, c),
      responseMeta: ({ errors: [error] }) => (error ? { status: getPublicError(error).status ?? 500 } : {}),
    });
  };
