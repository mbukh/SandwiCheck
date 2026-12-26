import { Hono } from 'hono';
import { ROLE, sandwichFilterSchema, sandwichSchema } from '@sandwicheck/shared';
import {
  createSandwich,
  deleteSandwich,
  getSandwich,
  getSandwiches,
  updateSandwich,
  voteForSandwich,
} from '#controllers/sandwichesController.ts';
import { authorize, protect } from '#middleware/authMiddleware.ts';
import type { AppEnv } from '#types/app.ts';
import { reply } from '#utils/reply.ts';
import { readJson, readQuery } from '#utils/requestInput.ts';

const router = new Hono<AppEnv>();

router.get('/', async (c) => {
  const sandwiches = await getSandwiches(readQuery(c, sandwichFilterSchema));
  return reply(c, { message: 'Sandwiches retrieved', count: sandwiches.length, data: sandwiches });
});

router.post('/', protect, async (c) =>
  reply(
    c,
    {
      message: 'Sandwich created',
      data: await createSandwich(c.get('actor').user, await readJson(c, sandwichSchema)),
    },
    201,
  ),
);

/*
 * Voting requires authentication (but not ownership — you vote on others' sandwiches).
 * A vote also adds the sandwich to the voter's favorites and is idempotent per user,
 * so no per-IP rate limit is needed (and one would penalize a NAT household).
 */
router.post('/:sandwichId/vote', protect, async (c) =>
  reply(c, { data: await voteForSandwich(c.get('actor').user, c.req.param('sandwichId')) }),
);

router.get('/:sandwichId', async (c) => reply(c, { data: await getSandwich(c.req.param('sandwichId')) }));

router.put('/:sandwichId', protect, authorize(ROLE.user), async (c) =>
  reply(c, {
    message: 'Sandwich updated',
    data: await updateSandwich(c.req.param('sandwichId'), await readJson(c, sandwichSchema)),
  }),
);

router.delete('/:sandwichId', protect, authorize(ROLE.user), async (c) => {
  await deleteSandwich(c.req.param('sandwichId'));
  return reply(c, { message: 'Sandwich removed from the user' });
});

export default router;
