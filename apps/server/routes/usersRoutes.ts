import { Hono } from 'hono';
import { ROLE, updateUserSchema, weekMenuItemSchema } from '@sandwicheck/shared';
import { deleteUser, getUser, getUsers, updateUser } from '#controllers/usersController.ts';
import { addSandwichToWeekMenu, removeSandwichFromWeekMenu } from '#controllers/userWeekMenuController.ts';
import { authorize, protect } from '#middleware/authMiddleware.ts';
import type { AppEnv } from '#types/app.ts';
import { reply } from '#utils/reply.ts';
import { limitForm, readForm, readJson } from '#utils/requestInput.ts';
import { resizeProfilePicture } from '#utils/resizeProfilePicture.ts';

const PICTURE_FIELD = 'profilePicture';

const router = new Hono<AppEnv>();

router.get('/', protect, authorize(ROLE.admin), async (c) => reply(c, { data: await getUsers() }));

router.get('/current', protect, async (c) => reply(c, { data: await getUser(c.get('actor').user.id) }));

router.put('/:userId/week-menu/:day', protect, authorize(ROLE.user, ROLE.parent), async (c) => {
  const { userId, day } = c.req.param();
  const input = await readJson(c, weekMenuItemSchema);
  return reply(c, {
    message: 'Sandwich added to the week menu',
    data: await addSandwichToWeekMenu(userId, day, input),
  });
});

router.delete('/:userId/week-menu/:day', protect, authorize(ROLE.user, ROLE.parent), async (c) => {
  const { userId, day } = c.req.param();
  const input = await readJson(c, weekMenuItemSchema);
  return reply(c, {
    message: 'Sandwich removed from the week menu',
    data: await removeSandwichFromWeekMenu(userId, day, input),
  });
});

router.get('/:userId', protect, authorize(ROLE.user, ROLE.parent), async (c) =>
  reply(c, { data: await getUser(c.req.param('userId')) }),
);

router.put('/:userId', protect, authorize(ROLE.user, ROLE.parent), limitForm(1), async (c) => {
  const { input, images } = await readForm(c, updateUserSchema, [PICTURE_FIELD]);
  const upload = images[PICTURE_FIELD];
  const picture = upload && (await resizeProfilePicture(upload.buffer));
  return reply(c, { data: await updateUser(c.get('actor'), c.req.param('userId'), input, picture) });
});

router.delete('/:userId', protect, authorize(ROLE.user), async (c) => {
  await deleteUser(c.req.param('userId'));
  return reply(c, { message: 'User deleted successfully' });
});

export default router;
