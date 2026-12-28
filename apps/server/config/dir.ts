import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const UPLOADS_DIR = process.env.UPLOADS_DIR || path.join(__dirname, '..', 'uploads');

export const PROFILE_PICTURES_DIR = path.join(UPLOADS_DIR, 'profile-pictures');
export const INGREDIENTS_DIR = path.join(UPLOADS_DIR, 'ingredients');
export const SANDWICHES_DIR = path.join(UPLOADS_DIR, 'sandwiches');

/** Small copies in webp/<width>/<folder>/. Never the only version of a picture: this folder may be deleted at any time. */
export const WEBP_DIR = path.join(UPLOADS_DIR, 'webp');
