import { Link, useNavigate } from '@tanstack/react-router';
import { ROUTE_PATHS } from '@/constants/route-paths';
import { SANDWICH_IMAGES_PATH } from '@/constants/sandwich-constants';
import type { Sandwich } from '@/types/domain';

interface SandwichImageProps {
  sandwich: Sandwich;
  galleryPath: string;
  isModal: boolean;
}

const SandwichImage = ({ sandwich, galleryPath, isModal }: SandwichImageProps): React.JSX.Element => {
  const navigate = useNavigate();

  const image = sandwich.image && (
    <img
      src={`${import.meta.env.VITE_API_SERVER}/${SANDWICH_IMAGES_PATH}${sandwich.image}`}
      className="size-full object-contain drag-none"
      alt={sandwich.name}
      loading="lazy"
    />
  );

  if (isModal) {
    return <div className="aspect-square">{image}</div>;
  }

  const handleClick = (e: React.MouseEvent): void => {
    // Preserve native link behavior for middle-click, ctrl/cmd-click, and right-click
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) {
      return; // Let the browser handle it (open in new tab/window)
    }

    // Prevent default navigation when clicking from gallery
    if (galleryPath) {
      e.preventDefault();
      // Navigate to gallery route with sandwichId query param
      navigate({
        to: galleryPath,
        search: { sandwichId: sandwich.id },
        resetScroll: false,
      });
    }
  };

  return (
    <Link
      to={ROUTE_PATHS.SANDWICH}
      params={{ sandwichId: sandwich.id }}
      onClick={handleClick}
      className="press block aspect-square rounded-full"
      aria-label={`Open ${sandwich.name || 'sandwich'}`}
    >
      {image}
    </Link>
  );
};

export default SandwichImage;
