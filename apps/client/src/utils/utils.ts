export const capitalizeFirst = (string: string): string => string.charAt(0).toUpperCase() + string.slice(1);

/** "David Israel" → "DI", "Maya" → "M": the first letters of the first and the last word. */
export const getInitials = (name = ''): string => {
  const words = name.trim().split(/\s+/);
  // Spreading keeps an emoji whole.
  return [words[0], ...words.slice(1).slice(-1)]
    .map((word) => [...(word ?? '')][0] ?? '')
    .join('')
    .toUpperCase();
};

export interface TimeDifference {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

export const timeDifference = (date1: number, date2: number): TimeDifference => {
  const difference = date2 - date1;
  return {
    days: Math.floor(difference / 1000 / 60 / 60 / 24),
    hours: Math.floor(difference / 1000 / 60 / 60),
    minutes: Math.floor(difference / 1000 / 60),
    seconds: Math.floor(difference / 1000),
  };
};
