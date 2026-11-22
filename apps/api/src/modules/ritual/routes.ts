import { createRitualSchema, type CreateRitualInput } from '@paw/shared';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import type { Env } from '../../env';
import type { RequestDeps } from '../../lib/deps';
import { err } from '../../lib/errors';

type Vars = {
  deps: RequestDeps;
  userId: string | null;
};

const ritualRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

/** 今天 / 这个月的公开仪式计数；带会话时还有自己用掉的次数 */
ritualRoutes.get('/hall', async (c) => {
  const dto = await c.get('deps').tributeService.hall(c.get('userId'));
  return c.json(dto);
});

/** 河灯 / 孔明灯 / 烧信：只记下这件事，文字永远不上传 */
ritualRoutes.post('/rituals', zValidator('json', createRitualSchema), async (c) => {
  const userId = c.get('userId');
  if (!userId) throw err.unauthorized();
  const body = c.req.valid('json') as CreateRitualInput;
  const created = await c.get('deps').tributeService.rite(userId, body.kind, body.petId);
  return c.json(created, 201);
});

export { ritualRoutes };

export function mountRitualRoutes(app: Hono<{ Bindings: Env; Variables: Vars }>) {
  app.route('/', ritualRoutes);
}
