import { useState } from 'react';
import { Link, useLocation, useParams } from '@tanstack/react-router';
import { canManageFamily } from '@sandwicheck/shared';
import { ROUTE_PATHS } from '@/constants/route-paths';
import { useAuthGlobalContext } from '@/context/AuthGlobalContext';
import useReturnTo from '@/hooks/use-return-to';
import ActingBanner from './ActingBanner';
import HamburgerMenu from './HamburgerMenu';
import MobileMenu from './MobileMenu';

const Header = (): React.JSX.Element => {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const { logOut, currentUser: user } = useAuthGlobalContext();
  const { returnToSearch } = useReturnTo();
  const parameters = useParams({ strict: false });
  const sandwichId = parameters.sandwichId;
  const isBestGallery = useLocation({ select: ({ pathname }) => pathname === ROUTE_PATHS.BEST });

  const toggleMobileMenuHandler = (): void => {
    setIsMobileMenuOpen((state) => !state);
  };

  return (
    <header
      className={sandwichId ? 'hidden' : ''}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setIsMobileMenuOpen(false);
      }}
    >
      <ActingBanner />
      <MobileMenu
        isMobileMenuOpen={isMobileMenuOpen}
        toggleMobileMenuHandler={toggleMobileMenuHandler}
        onLogout={logOut}
        user={user}
        isBestGallery={isBestGallery}
      />

      <div className="navbar">
        <nav className="nav-container flex items-center justify-between px-5 md:px-12 xl:px-20">
          <div className="flex w-2/5 justify-start">
            <div className="lg:hidden">
              <HamburgerMenu mobileMenuToggler={toggleMobileMenuHandler} isMobileMenuOpen={isMobileMenuOpen} />
            </div>

            <div className="text-shadow-10 hidden uppercase lg:block xl:text-lg">
              <Link
                to={ROUTE_PATHS.CREATE}
                className="nav-link mr-6 font-bold xl:mr-10"
                activeProps={{ className: 'active' }}
              >
                Build a sandwich
              </Link>
              <Link
                to={ROUTE_PATHS.LATEST}
                className={`nav-link mr-6 xl:mr-10 ${isBestGallery ? 'active' : ''}`}
                activeProps={{ className: 'active' }}
              >
                Gallery
              </Link>
            </div>
          </div>

          <div className="flex">
            <Link to={ROUTE_PATHS.LATEST}>
              <div className="logo mx-auto">
                {user?.name ? (
                  <div className="text-shadow-5 grid place-items-center text-xs sm:text-base">
                    Let us
                    <br /> inspire you,
                    <br />
                    {user.firstName}
                  </div>
                ) : (
                  <div className="text-shadow-5 grid place-items-center text-xs sm:text-base">
                    Let us
                    <br /> inspire
                    <br /> you
                  </div>
                )}
              </div>
            </Link>
          </div>

          <div className="flex w-2/5 justify-end">
            <div className="text-shadow-10 hidden uppercase lg:block xl:text-lg">
              {user.id ? (
                <>
                  <Link to={ROUTE_PATHS.MENU} className="nav-link mr-6 font-bold" activeProps={{ className: 'active' }}>
                    My menu
                  </Link>
                  {canManageFamily(user) && (
                    <Link
                      to={ROUTE_PATHS.FAMILY}
                      className="nav-link ml-6 xl:mx-10"
                      activeProps={{ className: 'active' }}
                    >
                      My family
                    </Link>
                  )}

                  <button type="button" onClick={() => logOut()} className="nav-link ml-6 xl:ml-4">
                    Log out
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to={ROUTE_PATHS.LOGIN}
                    search={returnToSearch}
                    className="nav-link mr-6"
                    activeProps={{ className: 'active' }}
                  >
                    Log in
                  </Link>
                  <Link
                    to={ROUTE_PATHS.SIGNUP}
                    search={returnToSearch}
                    className="nav-link font-bold"
                    activeProps={{ className: 'active' }}
                  >
                    Sign up
                  </Link>
                </>
              )}
            </div>
          </div>
        </nav>
      </div>
    </header>
  );
};

export default Header;
