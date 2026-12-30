import { Hono } from 'hono';
import { ROLE, updateUserSchema } from '@sandwicheck/shared';
import { updateUser } from '#controllers/usersController.ts';
import { authorize, protect } from '#middleware/authMiddleware.ts';
import type { AppEnv } from '#types/app.ts';
import { reply } from '#utils/reply.ts';
import { limitForm, readForm } from '#utils/requestInput.ts';
import { resizeProfilePicture } from '#utils/resizeProfilePicture.ts';

const PICTURE_FIELD = 'profilePicture';

const router = new Hono<AppEnv>();

router.put('/:userId', protect, authorize(ROLE.user, ROLE.parent), limitForm(1), async (c) => {
  const { input, images } = await readForm(c, updateUserSchema, [PICTURE_FIELD]);
  const upload = images[PICTURE_FIELD];
  const picture = upload && (await resizeProfilePicture(upload.buffer));
  return reply(c, { data: await updateUser(c.get('actor'), c.req.param('userId'), input, picture) });
});

export default router;
