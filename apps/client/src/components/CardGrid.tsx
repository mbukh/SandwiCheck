import type { ReactNode } from 'react';

/** Cards of the galleries and of the family. */
const CardGrid = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <div className="card-grid grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-3 xl:grid-cols-4">{children}</div>
);

export default CardGrid;
