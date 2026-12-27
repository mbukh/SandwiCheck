import { Link } from '@tanstack/react-router';
import { canManageFamily } from '@sandwicheck/shared';
import { ROUTE_PATHS } from '@/constants/route-paths';
import useReturnTo from '@/hooks/use-return-to';
import useScrollLock from '@/hooks/use-scroll-lock';
import type { CurrentUser } from '@/types/domain';
import ActingBanner from './ActingBanner';

interface MobileMenuProps {
  isMobileMenuOpen: boolean;
  toggleMobileMenuHandler: () => void;
  onLogout: () => void;
  user: CurrentUser;
  isBestGallery: boolean;
}

const MobileMenu = ({
  isMobileMenuOpen,
  toggleMobileMenuHandler,
  onLogout,
  user,
  isBestGallery,
}: MobileMenuProps): React.JSX.Element => {
  const { returnToSearch } = useReturnTo();
  useScrollLock(isMobileMenuOpen);

  return (
    <div
      className={`mobile-menu fixed inset-0 z-40 flex justify-center ${isMobileMenuOpen ? 'open' : ''}`}
      onClick={toggleMobileMenuHandler}
    >
      <ActingBanner className="absolute top-0 left-0" />
      <nav className="flex flex-col items-center justify-center text-xl font-bold uppercase">
        <Link to={ROUTE_PATHS.CREATE} className="nav-link" activeProps={{ className: 'active' }}>
          Build a sandwich
        </Link>
        <Link
          to={ROUTE_PATHS.LATEST}
          className={`nav-link ${isBestGallery ? 'active' : ''}`}
          activeProps={{ className: 'active' }}
        >
          Gallery
        </Link>
        {user.id ? (
          <>
            <Link to={ROUTE_PATHS.MENU} className="nav-link" activeProps={{ className: 'active' }}>
              My menu
            </Link>
            {canManageFamily(user) && (
              <Link to={ROUTE_PATHS.FAMILY} className="nav-link" activeProps={{ className: 'active' }}>
                My family
              </Link>
            )}
            <button type="button" onClick={() => onLogout()} className="nav-link">
              Log out
            </button>
          </>
        ) : (
          <>
            <Link to={ROUTE_PATHS.LOGIN} className="nav-link" search={returnToSearch}>
              Log in
            </Link>
            <Link to={ROUTE_PATHS.SIGNUP} className="nav-link" search={returnToSearch}>
              Sign up
            </Link>
          </>
        )}
      </nav>
    </div>
  );
};

export default MobileMenu;
