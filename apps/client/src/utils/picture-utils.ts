import { PICTURE_WIDTHS } from '@sandwicheck/shared';

type PictureFolder = keyof typeof PICTURE_WIDTHS;

/** Address of the small WebP copy that the server makes of an uploaded picture. */
export const getPictureUrl = <Folder extends PictureFolder>(
  folder: Folder,
  name: string,
  width: (typeof PICTURE_WIDTHS)[Folder][number],
): string => `${import.meta.env.VITE_API_SERVER}/uploads/webp/${width}/${folder}/${name}.webp`;

/** All sizes of a sandwich picture: the browser takes the smallest one that is sharp on its screen. */
export const getSandwichPictureSrcSet = (name: string): string =>
  PICTURE_WIDTHS.sandwiches.map((width) => `${getPictureUrl('sandwiches', name, width)} ${width}w`).join(', ');
