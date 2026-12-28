import fs from 'node:fs/promises';
import path from 'node:path';
import { PICTURE_WIDTHS } from '@sandwicheck/shared';
import sharp from 'sharp';
import { UPLOADS_DIR, WEBP_DIR } from '#config/dir.ts';
import { writeWholeFile } from './fileUtils.ts';

const WIDTHS = new Map<string, readonly number[]>(Object.entries(PICTURE_WIDTHS));
const QUALITY = 80;

// Copies being made right now, so that two visitors do not start the same work.
const jobs = new Map<string, Promise<void>>();

const getCopyPath = (width: number, folder: string, name: string): string =>
  path.join(WEBP_DIR, String(width), folder, `${name}.webp`);

/**
 * Make the small WebP copy of an uploaded picture, unless there is one of this very version of the picture.
 * Returns false when there is no such picture or size. The name must be free of `/` and `.`.
 */
export const ensureWebpCopy = async (width: number, folder: string, name: string): Promise<boolean> => {
  if (!WIDTHS.get(folder)?.includes(width)) return false;

  const original = path.join(UPLOADS_DIR, folder, `${name}.${process.env.INGREDIENTS_IMAGE_EXTENSION}`);
  const copy = getCopyPath(width, folder, name);

  const [originalDate, copyDate] = await Promise.all([getDate(original), getDate(copy)]);
  if (!originalDate) return false;

  if (copyDate?.getTime() !== originalDate.getTime()) {
    const job = jobs.get(copy) ?? makeCopy(original, copy, width, originalDate).finally(() => jobs.delete(copy));
    jobs.set(copy, job);
    await job;
  }
  return true;
};

export const removeWebpCopies = async (folder: string, fileNames: string[]): Promise<void> => {
  const widths = WIDTHS.get(folder) ?? [];
  const copies = fileNames.flatMap((file) => widths.map((width) => getCopyPath(width, folder, path.parse(file).name)));
  await Promise.all(copies.map((copy) => fs.rm(copy, { force: true })));
};

// === UTILS === //

/** The time of the last change in whole milliseconds, or undefined when there is no such file. */
async function getDate(file: string): Promise<Date | undefined> {
  try {
    const { mtimeMs } = await fs.stat(file);
    return new Date(Math.trunc(mtimeMs));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

async function makeCopy(original: string, copy: string, width: number, date: Date): Promise<void> {
  const webp = await sharp(original).resize({ width, withoutEnlargement: true }).webp({ quality: QUALITY }).toBuffer();
  await fs.mkdir(path.dirname(copy), { recursive: true });
  // The date tells later which version of the picture this is a copy of.
  await writeWholeFile(copy, webp, date);
}
