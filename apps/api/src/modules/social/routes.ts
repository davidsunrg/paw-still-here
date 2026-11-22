import { createReplySchema, type CreateReplyInput } from '@paw/shared';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import type { Env } from '../../env';
import type { RequestDeps } from '../../lib/deps';
import { err } from '../../lib/errors';

type Vars = {
  deps: RequestDeps;
  userId: string | null;
};

const socialRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

function requireUser(userId: string | null): string {
  if (!userId) throw err.unauthorized();
  return userId;
}

/** 这位访客的星火：终身累计、今天用了多少、下一个里程碑 */
socialRoutes.get('/me', async (c) => {
  const userId = requireUser(c.get('userId'));
  const sparks = await c.get('deps').tributeService.sparks(userId);
  return c.json({ sparks });
});

/** 送一颗爱心 */
socialRoutes.put('/letters/:id/heart', async (c) => {
  const userId = requireUser(c.get('userId'));
  const dto = await c.get('deps').tributeService.heart(userId, c.req.param('id'), true);
  return c.json(dto);
});

/** 收回一颗爱心 */
socialRoutes.delete('/letters/:id/heart', async (c) => {
  const userId = requireUser(c.get('userId'));
  const dto = await c.get('deps').tributeService.heart(userId, c.req.param('id'), false);
  return c.json(dto);
});

/** 回一句话：只有一层 */
socialRoutes.post('/letters/:id/replies', zValidator('json', createReplySchema), async (c) => {
  const userId = requireUser(c.get('userId'));
  const body = c.req.valid('json') as CreateReplyInput;
  const created = await c.get('deps').tributeService.reply(userId, c.req.param('id'), body.text);
  return c.json(created, 201);
});

/** 举报 / 屏蔽：之后这封信对这位访客不再显示 */
socialRoutes.post('/letters/:id/report', async (c) => {
  const userId = requireUser(c.get('userId'));
  await c.get('deps').tributeService.report(userId, c.req.param('id'));
  return c.body(null, 204);
});

export { socialRoutes };

export function mountSocialRoutes(app: Hono<{ Bindings: Env; Variables: Vars }>) {
  app.route('/', socialRoutes);
}
