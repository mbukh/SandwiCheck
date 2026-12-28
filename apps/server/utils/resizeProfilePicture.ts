import createHttpError from 'http-errors';
import sharp from 'sharp';

const width = Number.parseInt(process.env.USER_IMAGE_WIDTH ?? '', 10);
const height = Number.parseInt(process.env.USER_IMAGE_HEIGHT ?? '', 10);

export const resizeProfilePicture = async (picture: Buffer): Promise<Buffer> => {
  try {
    return await sharp(picture).resize(width, height, { fit: 'cover' }).jpeg({ quality: 65 }).toBuffer();
  } catch {
    throw createHttpError.BadRequest('Unsupported image format');
  }
};
