import { QueryClient } from '@tanstack/react-query';
import type { AppRouter } from '@sandwicheck/server/trpc';
import type { ApiErrorResponse } from '@sandwicheck/shared';
import { createTRPCClient, httpLink, routerType, TRPCClientError } from '@trpc/client';
import { createTRPCOptionsProxy } from '@trpc/tanstack-react-query';
import type { ApiResult } from '@/types/api';

/** Something other than our server answered, e.g. the proxy in front of it while it restarts. */
class ForeignAnswerError extends Error {
  readonly status: number;

  constructor(status: number) {
    super('The server has a problem. Please try again in a few minutes.');
    this.status = status;
  }
}

/** Calls the server directly. For changes; what a page shows comes from `useQuery` with `trpc`. */
export const api = createTRPCClient({
  router: routerType<AppRouter>(),
  links: [
    httpLink({
      url: `${import.meta.env.VITE_API_SERVER}/api/trpc`,
      // The API lives on another domain, and the login is a cookie.
      fetch: async (url, options) => {
        const response = await fetch(url, { ...(options as RequestInit), credentials: 'include' });
        if (!response.headers.get('content-type')?.includes('json')) {
          throw new ForeignAnswerError(response.status);
        }
        return response;
      },
    }),
  ],
});

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      // A failed load says so at once, with a button to try again. Also without a network, instead of waiting for one.
      retry: false,
      networkMode: 'always',
      refetchOnWindowFocus: false,
    },
  },
});

/** Options for `useQuery` and keys of the cache, by procedure. */
export const trpc = createTRPCOptionsProxy({ client: api, queryClient });

/** What to tell about a failed call. Status 0: there was no answer. */
export const getApiError = (error: unknown): ApiErrorResponse['error'] => {
  if (error instanceof TRPCClientError) {
    // Limits answer before tRPC does, in the format of the other addresses.
    const plainReply = error.meta?.responseJSON as Partial<ApiErrorResponse> | undefined;
    const known = (error.data as ApiErrorResponse['error'] | undefined) ?? plainReply?.error;
    if (known?.message) return known;

    if (error.cause instanceof ForeignAnswerError) {
      return { status: error.cause.status, message: error.cause.message };
    }
  }
  return { status: 0, message: 'No connection to the server. Check your internet and try again.' };
};

export const toResult = async <TData>(call: Promise<TData>): Promise<ApiResult<TData>> => {
  try {
    return { success: true, data: await call };
  } catch (error) {
    return { success: false, error: getApiError(error) };
  }
};

/** Lists load again the next time they are opened. What is on screen now stays as it is. */
export const refreshSandwichLists = (): void => {
  void queryClient.invalidateQueries({ ...trpc.sandwiches.pathFilter(), refetchType: 'none' });
  void queryClient.invalidateQueries({ ...trpc.users.pathFilter(), refetchType: 'none' });
};

/** For when another person starts to use the app, also a parent as their child. */
export const forgetPrivateData = (): void => {
  queryClient.removeQueries(trpc.users.pathFilter());
};
