import type { ReactNode } from 'react';

const ICON_PATHS = {
  success: 'M9 12l2 2 4-4m6 2a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  invalid: 'M9 9l6 6m0-6l-6 6m12-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  expired: 'M12 8v4l3 3m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  warning: 'M12 8v4m0 4h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
} as const;

export type PanelIcon = keyof typeof ICON_PATHS;

interface PanelProps {
  title: string;
  /** Marks a message about how something ended. */
  icon?: PanelIcon;
  children?: ReactNode;
}

/** White panel with a title: a form or a message. */
const Panel = ({ title, icon, children }: PanelProps): React.JSX.Element => (
  <div className="panel mx-auto flex w-full max-w-md flex-col gap-4 text-center text-balance">
    {icon && (
      <svg
        className="mx-auto size-14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={ICON_PATHS[icon]} />
      </svg>
    )}
    <h1 className="text-xl leading-tight font-bold uppercase sm:text-2xl">{title}</h1>
    {children}
  </div>
);

export default Panel;
