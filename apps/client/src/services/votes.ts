import type { ApiResult } from '@/types/api';
import type { CurrentUser, Sandwich } from '@/types/domain';
import { api, queryClient, refreshSandwichLists, toResult, trpc } from './trpc.ts';

export const hasUserVotedForSandwich = (sandwich: Sandwich, user: CurrentUser): boolean => {
  // Voting requires an account; a logged-out visitor has never voted.
  if (!user.id) return false;

  // A vote adds the sandwich to the user's favorites, so a favorited sandwich is a voted one.
  return user.favoriteSandwiches?.includes(sandwich.id) ?? false;
};

export const voteForSandwich = async ({ sandwichId }: { sandwichId: string }): Promise<ApiResult<Sandwich | null>> => {
  /*
   * Casts an authenticated vote. The server couples voting to favorites: a single
   * call increments the sandwich's votesCount and adds it to the caller's favorites
   * (idempotent per user). Logged-out visitors are routed to signup by the caller.
   */
  const result = await toResult(api.sandwiches.vote.mutate({ sandwichId }));
  if (result.success) {
    refreshSandwichLists();
    // The number of votes is right at once when the sandwich is opened again.
    const votesCount = result.data?.votesCount;
    const queryKey = trpc.sandwiches.byId.queryKey({ sandwichId });
    // An answer that is still on its way may not have the vote.
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData(queryKey, (known) =>
      known && votesCount !== undefined ? { ...known, votesCount } : known,
    );
  }
  return result;
};
