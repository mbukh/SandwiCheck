import CardGrid from '@/components/CardGrid';

/** As many as fill a screen. */
const COUNT = 8;

/** Holds the places of the cards while a gallery loads. Each is as high as a card with a name of one line. */
const SandwichCardPlaceholders = (): React.JSX.Element => (
  <div role="status" aria-label="Loading">
    <CardGrid>
      {Array.from({ length: COUNT }, (_, index) => (
        <div
          key={index}
          className={`card-bg-${(index % 4) + 1} box-shadow-10 placeholder p-2 sm:p-4`}
          aria-hidden="true"
        >
          <p className="text-sm sm:text-base xl:text-lg">&nbsp;</p>
          <p className="text-xs sm:text-sm">&nbsp;</p>
          <div className="card-orb mx-auto aspect-square w-full" />
          <div className="h-11" />
        </div>
      ))}
    </CardGrid>
  </div>
);

export default SandwichCardPlaceholders;
