import createHttpError from 'http-errors';
import sharp from 'sharp';
import { INGREDIENTS_DIR } from '#config/dir.ts';
import { ALL_IMAGE_FIELDS, imageFieldsByType } from '#constants/ingredientsConstants.ts';
import type { UploadedImages } from '#types/app.ts';
import { removeFilesInPath, saveBufferToFile } from '#utils/fileUtils.ts';
import logger from './logger.ts';
import { removeWebpCopies } from './webpCopies.ts';

type ImageField = { fieldName: string; title: string; suffix: string };

export const removeAllIngredientImagesByImageBase = async (filenameBase: string): Promise<void> => {
  const allPossibleFiles = ALL_IMAGE_FIELDS.map(
    ({ suffix }) => `${filenameBase}${suffix}.${process.env.INGREDIENTS_IMAGE_EXTENSION}`,
  );

  await Promise.all([
    removeFilesInPath(INGREDIENTS_DIR, allPossibleFiles),
    removeWebpCopies('ingredients', allPossibleFiles),
  ]);
};

export const saveIngredientImages = async ({
  images,
  type,
  areAllFieldsRequired,
  filenameBase,
}: {
  images: UploadedImages;
  type: string;
  areAllFieldsRequired: boolean;
  filenameBase: string;
}): Promise<string[]> => {
  const requiredFields = areAllFieldsRequired ? imageFieldsByType(type) : getUploadedImageFieldsByType(images, type);

  try {
    await validateImages(images, requiredFields);

    const savedFileNames = await saveFiles(images, requiredFields, filenameBase);

    return savedFileNames;
  } catch (error) {
    if (!(error instanceof createHttpError.HttpError)) {
      logger.error('Error saving file on server:', error);

      // Only for a new ingredient: one that is being changed keeps the pictures it had.
      if (areAllFieldsRequired) await removeAllIngredientImagesByImageBase(filenameBase);
    }

    throw error;
  }
};

// === UTILS === //

function getUploadedImageFieldsByType(images: UploadedImages, type: string): ImageField[] {
  const imageFields = imageFieldsByType(type);
  return imageFields.filter((imageField) => Object.prototype.hasOwnProperty.call(images, imageField.fieldName));
}

async function validateImages(images: UploadedImages, requiredFields: ImageField[]): Promise<void> {
  for (const { fieldName, title } of requiredFields) {
    const file = images[fieldName];

    if (!file) {
      throw new createHttpError.BadRequest(`All images are required. Check image for ${title}`);
    }

    const { buffer, extension } = file;

    if (extension !== 'png' || !(await hasTransparency(buffer))) {
      throw new createHttpError.BadRequest(`Only transparent PNG files are allowed. Check image for ${title}`);
    }
  }
}

async function hasTransparency(pngFileBuffer: Buffer): Promise<boolean> {
  try {
    const metadata = await sharp(pngFileBuffer).metadata();
    return metadata.channels === 4;
  } catch (error) {
    logger.error('Error checking transparency:', error);
    return false;
  }
}

async function saveFiles(
  images: UploadedImages,
  requiredFields: ImageField[],
  filenameBase: string,
): Promise<string[]> {
  const savedFileNames = await Promise.all(
    requiredFields.map(async ({ fieldName, suffix }) => {
      const file = images[fieldName];

      if (!file) {
        throw new Error('Save error');
      }

      const { buffer } = file;
      const fileName = `${filenameBase}${suffix}.${process.env.INGREDIENTS_IMAGE_EXTENSION}`;
      const result = await saveBufferToFile(buffer, INGREDIENTS_DIR, fileName);

      if (!result) {
        throw new Error('Save error');
      }

      return fileName;
    }),
  );

  return savedFileNames;
}
