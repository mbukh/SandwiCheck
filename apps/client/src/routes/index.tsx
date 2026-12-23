import { createFileRoute, redirect } from '@tanstack/react-router';
import { ROUTE_PATHS } from '@/constants/route-paths';

export const Route = createFileRoute('/')({
  beforeLoad: () => {
    throw redirect({ to: ROUTE_PATHS.LATEST, search: true, replace: true });
  },
});
