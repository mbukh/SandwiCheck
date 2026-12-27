import { createFileRoute } from '@tanstack/react-router';
import SandwichBuilder from '@/components/Sandwich/Builder/SandwichBuilder';
import SandwichContextProvider from '@/context/SandwichContext';
import { ingredientsQuery } from '@/services/api-ingredients';
import { queryClient } from '@/services/trpc';

export const Route = createFileRoute('/create')({
  // Loads them again when they are older than a few minutes. The page does not wait for it.
  loader: () => void queryClient.prefetchQuery(ingredientsQuery),
  component: () => (
    <SandwichContextProvider>
      <SandwichBuilder />
    </SandwichContextProvider>
  ),
});
