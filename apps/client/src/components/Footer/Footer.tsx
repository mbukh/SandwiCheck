import { Link } from '@tanstack/react-router';
import github from '@/assets/images/icons/github.svg';
import { ROUTE_PATHS } from '@/constants/route-paths';

const PAGES = [
  { to: ROUTE_PATHS.ABOUT, label: 'About' },
  { to: ROUTE_PATHS.PRIVACY, label: 'Privacy' },
  { to: ROUTE_PATHS.TERMS, label: 'Terms' },
] as const;

const Footer = (): React.JSX.Element => {
  return (
    <footer className="footer fixed bottom-0 z-10 w-full bg-cyan2-500 text-white">
      <div className="flex h-full items-center px-5 md:px-12 xl:px-20">
        <nav>
          <ul className="text-shadow-3 flex text-center text-xxs uppercase md:text-xs">
            <li className="mr-4 md:mr-8">
              <a className="hover:opacity-80" href="https://mbukh.dev" target="_blank" rel="noopener noreferrer">
                MBUKH.dev
              </a>
            </li>
            {PAGES.map(({ to, label }) => (
              <li key={to} className="mr-4 md:mr-8">
                <Link to={to} className="hover:opacity-80">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <div className="footer__triangle pointer-events-none absolute right-0 bottom-0">
        <a
          className="pointer-events-auto"
          href="https://github.com/mbukh/SandwiCheck"
          target="_blank"
          rel="noopener noreferrer"
        >
          <img
            className="absolute right-0 bottom-0 mr-5 mb-4 block md:mr-12 md:mb-5 md:w-16 xl:mr-20"
            src={github}
            alt="Github logo"
            width="50"
            height="50"
          />
        </a>
      </div>
    </footer>
  );
};

export default Footer;
