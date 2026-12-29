import { createFileRoute } from '@tanstack/react-router';
import SandwichGallery from '@/components/Sandwich/SandwichGallery';
import { preloadPublicGallery } from '@/hooks/use-gallery';

export const Route = createFileRoute('/best')({
  loader: () => preloadPublicGallery('votesCount'),
  component: () => <SandwichGallery galleryType="best" />,
});
