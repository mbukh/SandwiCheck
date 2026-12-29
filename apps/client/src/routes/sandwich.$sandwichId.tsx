import { createFileRoute } from '@tanstack/react-router';
import * as v from 'valibot';
import SandwichModal from '@/components/Sandwich/SandwichModal';
import { ROUTE_PATHS } from '@/constants/route-paths';
import { sandwichIdSchema } from '@/schemas/routeParams';
import { queryClient, trpc } from '@/services/trpc';

export const Route = createFileRoute('/sandwich/$sandwichId')({
  params: {
    parse: (raw) => v.parse(sandwichIdSchema, raw),
  },
  // The page does not wait for it.
  loader: ({ params: { sandwichId } }) =>
    void queryClient.prefetchQuery(trpc.sandwiches.byId.queryOptions({ sandwichId })),
  component: () => <SandwichModal closeLink={ROUTE_PATHS.LATEST} />,
});
