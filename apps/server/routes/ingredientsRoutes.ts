import { Hono } from 'hono';
import { ingredientSchema, ROLE } from '@sandwicheck/shared';
import { ALL_IMAGE_FIELDS } from '#constants/ingredientsConstants.ts';
import { createIngredient, updateIngredient } from '#controllers/ingredientsController.ts';
import { authorize, protect } from '#middleware/authMiddleware.ts';
import type { AppEnv } from '#types/app.ts';
import { reply } from '#utils/reply.ts';
import { limitForm, readForm } from '#utils/requestInput.ts';

const IMAGE_FIELDS = ALL_IMAGE_FIELDS.map(({ fieldName }) => fieldName);
const limitImages = limitForm(IMAGE_FIELDS.length);

const router = new Hono<AppEnv>();

router.post('/', protect, authorize(ROLE.admin), limitImages, async (c) => {
  const { input, images } = await readForm(c, ingredientSchema, IMAGE_FIELDS);
  return reply(c, { data: await createIngredient(input, images) }, 201);
});

router.put('/:ingredientId', protect, authorize(ROLE.admin), limitImages, async (c) => {
  const { input, images } = await readForm(c, ingredientSchema, IMAGE_FIELDS);
  return reply(c, { data: await updateIngredient(c.req.param('ingredientId'), input, images) });
});

export default router;
