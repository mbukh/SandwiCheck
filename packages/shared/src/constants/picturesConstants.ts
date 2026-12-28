/**
 * Widths in pixels of the small WebP copies that the server offers of the pictures in each uploads folder. The pictures
 * are 650 wide. To offer one more size, add it here: the server makes each copy when it is first asked for.
 * Ingredients have one size: copies of 500 come out heavier, and with a smaller one in the list of the builder, each
 * picked layer would have to load again for the stage.
 */
export const PICTURE_WIDTHS = {
  ingredients: [650],
  sandwiches: [300, 500, 650],
} as const;
