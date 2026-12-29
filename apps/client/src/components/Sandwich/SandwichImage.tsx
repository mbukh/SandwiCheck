import { Link, useNavigate } from '@tanstack/react-router';
import { ROUTE_PATHS } from '@/constants/route-paths';
import type { Sandwich } from '@/types/domain';
import { getPictureUrl, getSandwichPictureSrcSet } from '@/utils/picture-utils';

interface SandwichImageProps {
  sandwich: Sandwich;
  galleryPath: string;
  isModal: boolean;
  /** Something sharper takes its place soon, so the file that the gallery has loaded already is enough. */
  isTemporary?: boolean;
  /** The picture is there, or there is none. */
  onSettled?: () => void;
}

const SandwichImage = ({
  sandwich,
  galleryPath,
  isModal,
  isTemporary = false,
  onSettled,
}: SandwichImageProps): React.JSX.Element => {
  const navigate = useNavigate();

  const pictureName = sandwich.image?.replace(/\.png$/, '');
  const image = pictureName && (
    <img
      loading={isModal ? 'eager' : 'lazy'}
      fetchPriority={isModal ? 'high' : undefined}
      // How wide the picture is on the page.
      sizes={isModal && !isTemporary ? '(min-width: 768px) 24rem, 19rem' : '(min-width: 640px) 250px, 40vw'}
      srcSet={getSandwichPictureSrcSet(pictureName)}
      src={getPictureUrl('sandwiches', pictureName, 500)}
      className="size-full object-contain drag-none"
      alt={sandwich.name}
      onLoad={onSettled}
      onError={onSettled}
    />
  );

  if (isModal) {
    return <span className="block aspect-square">{image}</span>;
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
