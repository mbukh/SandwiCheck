import { Link } from '@tanstack/react-router';
import { ROUTE_PATHS } from '@/constants/route-paths';
import useReturnTo from '@/hooks/use-return-to';
import type { CurrentUser } from '@/types/domain';
import ActingBanner from './ActingBanner';

interface MobileMenuProps {
  isMobileMenuOpen: boolean;
  toggleMobileMenuHandler: () => void;
  onLogout: () => void;
  user: CurrentUser;
}

const MobileMenu = ({
  isMobileMenuOpen,
  toggleMobileMenuHandler,
  onLogout,
  user,
}: MobileMenuProps): React.JSX.Element => {
  const { returnToSearch } = useReturnTo();

  return (
    <div
      className={`mobile-menu fade fixed inset-0 z-9998 flex h-full w-full justify-center ${isMobileMenuOpen ? 'open' : 'close'}`}
    >
      <ActingBanner className="absolute top-0 left-0" />
      <nav
        className="navbar flex flex-col items-center justify-center text-xl font-bold uppercase"
        onClick={toggleMobileMenuHandler}
      >
        <Link to={ROUTE_PATHS.CREATE} activeProps={{ className: 'active' }}>
          Build a sandwich
        </Link>
        <Link to={ROUTE_PATHS.LATEST} activeProps={{ className: 'active' }}>
          Gallery
        </Link>
        {user.id ? (
          <>
            <Link to={ROUTE_PATHS.MENU} activeProps={{ className: 'active' }}>
              My menu
            </Link>
            {user.roles?.includes('parent') && (
              <Link to={ROUTE_PATHS.FAMILY} activeProps={{ className: 'active' }}>
                My family
              </Link>
            )}
            <button type="button" onClick={() => onLogout()} className="cursor-pointer uppercase">
              Log out
            </button>
          </>
        ) : (
          <>
            <Link to={ROUTE_PATHS.LOGIN} search={returnToSearch}>
              Log in
            </Link>
            <Link to={ROUTE_PATHS.SIGNUP} search={returnToSearch}>
              Signup
            </Link>
          </>
        )}
      </nav>
    </div>
  );
};

export default MobileMenu;
