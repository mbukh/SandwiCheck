const ICON_PATHS = {
  shuffle: 'M3 7h3.5L15 17h6M3 17h3.5l2.6-3.1M12.4 10.1 15 7h6M18 4l3 3-3 3M18 14l3 3-3 3',
  undo: 'M8 5 4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11h-4',
  reset: 'M7 7l10 10M17 7 7 17M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18',
  save: 'M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M7 3v5h8V3M7 21v-7h10v7',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  previous: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  plus: 'M12 5v14M5 12h14',
  link: 'M10 14a4 4 0 0 0 5.7 0l3.6-3.6a4 4 0 0 0-5.7-5.7L12.5 6M14 10a4 4 0 0 0-5.7 0l-3.6 3.6a4 4 0 0 0 5.7 5.7l1.1-1.3',
  search: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13M15.5 15.5 21 21',
  close: 'M6 6l12 12M18 6 6 18',
  lock: 'M8 11V7.5a4 4 0 0 1 8 0V11M5 11h14v9H5z',
  leaf: 'M20 4c0 9-4.5 14-12 14-1.5 0-3-.5-3-3C5 8 11 4 20 4M4 21c1.5-5.5 5-9 10-11',
  check: 'M5 13l4.5 4.5L19 7',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  alert: 'M12 8v4m0 4h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
} as const;

interface IconProps {
  name: keyof typeof ICON_PATHS;
}

const Icon = ({ name }: IconProps): React.JSX.Element => (
  <svg
    className="size-5 flex-none"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={name === 'grip' ? 3 : 2.25}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={ICON_PATHS[name]} />
  </svg>
);

export default Icon;
