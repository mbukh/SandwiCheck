import { Hono } from 'hono';
import { ingredientFilterSchema, ingredientSchema, ROLE } from '@sandwicheck/shared';
import { ALL_IMAGE_FIELDS } from '#constants/ingredientsConstants.ts';
import {
  createIngredient,
  deleteIngredient,
  getIngredient,
  getIngredients,
  updateIngredient,
} from '#controllers/ingredientsController.ts';
import { authorize, protect } from '#middleware/authMiddleware.ts';
import type { AppEnv } from '#types/app.ts';
import { reply } from '#utils/reply.ts';
import { limitForm, readForm, readQuery } from '#utils/requestInput.ts';

const IMAGE_FIELDS = ALL_IMAGE_FIELDS.map(({ fieldName }) => fieldName);
const limitImages = limitForm(IMAGE_FIELDS.length);

const router = new Hono<AppEnv>();

router.get('/', async (c) => reply(c, { data: await getIngredients(readQuery(c, ingredientFilterSchema)) }));

router.post('/', protect, authorize(ROLE.admin), limitImages, async (c) => {
  const { input, images } = await readForm(c, ingredientSchema, IMAGE_FIELDS);
  return reply(c, { data: await createIngredient(input, images) }, 201);
});

router.get('/:ingredientId', async (c) => reply(c, { data: await getIngredient(c.req.param('ingredientId')) }));

router.put('/:ingredientId', protect, authorize(ROLE.admin), limitImages, async (c) => {
  const { input, images } = await readForm(c, ingredientSchema, IMAGE_FIELDS);
  return reply(c, { data: await updateIngredient(c.req.param('ingredientId'), input, images) });
});

router.delete('/:ingredientId', protect, authorize(ROLE.admin), async (c) =>
  reply(c, {
    message: 'Ingredient successfully deleted',
    data: await deleteIngredient(c.req.param('ingredientId')),
  }),
);

export default router;
