/**
 * Widths in pixels of the small WebP copies that the server offers of the pictures in each uploads folder. The pictures
 * are 650 wide. To offer one more size, add it here: the server makes each copy when it is first asked for.
 * No 500 for ingredients: those copies come out heavier than the ones in full size.
 */
export const PICTURE_WIDTHS = {
  ingredients: [650],
  sandwiches: [500, 650],
} as const;
