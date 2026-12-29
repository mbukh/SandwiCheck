import { createFileRoute } from '@tanstack/react-router';
import SandwichGallery from '@/components/Sandwich/SandwichGallery';
import { preloadPublicGallery } from '@/hooks/use-gallery';

export const Route = createFileRoute('/latest')({
  loader: () => preloadPublicGallery('createdAt'),
  component: () => <SandwichGallery galleryType="latest" />,
});
