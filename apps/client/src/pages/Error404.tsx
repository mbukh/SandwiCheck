import { Link } from '@tanstack/react-router';
import { ROUTE_PATHS } from '@/constants/route-paths';
import usePageTitle from '@/hooks/use-page-title';

const Error404 = (): React.JSX.Element => {
  usePageTitle('Page not found');

  return (
    <main className="error404-content mx-auto max-w-2xl px-5 pt-4 pb-12 text-center">
      <h1 className="text-shadow-5 mb-4 text-2xl leading-tight font-bold text-white uppercase md:text-3xl lg:text-4xl">
        Oops! This Sandwich Got Away!
      </h1>

      <p className="text-shadow-5 mx-auto mb-8 max-w-lg text-lg leading-relaxed text-white md:text-xl lg:text-2xl">
        We couldn&apos;t find the page you&apos;re looking for. It might have been eaten or moved to a different
        location.
      </p>

      <div className="mb-8 flex justify-center gap-4 md:gap-6">
        <span className="error404-digit font-bold text-magenta">4</span>
        <div className="error404-sandwich-orb">
          <div className="card-orb">
            <div className="error404-sandwich-emoji">🥪</div>
          </div>
        </div>
        <span className="error404-digit font-bold text-magenta">4</span>
      </div>

      <p className="text-shadow-5 mx-auto mb-8 max-w-md text-sm leading-relaxed text-white opacity-90 md:text-base">
        Don&apos;t worry though - we have plenty of other delicious sandwiches waiting for you!
      </p>

      <div className="flex flex-wrap justify-center gap-4">
        <Link to={ROUTE_PATHS.CREATE} className="button button-primary">
          Build a Sandwich
        </Link>
        <Link to={ROUTE_PATHS.LATEST} className="button">
          Browse Gallery
        </Link>
      </div>
    </main>
  );
};

export default Error404;
