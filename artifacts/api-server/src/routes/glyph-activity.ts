import { eq, inArray } from 'drizzle-orm';
import { Router } from 'express';
import { glyphEvents, glyphMessages } from '@workspace/db';
import {
  ListActivityQueryParams,
  ListActivityResponse,
} from '@workspace/api-zod';
import { withOwnerTransaction } from '../lib/owner-database';
import { listOwnerActivity } from '../lib/glyph-queries';
import { userId } from './glyph-route-context';

const router = Router();

router.get('/glyph/activity', async (req, res): Promise<void> => {
  const parsed = ListActivityQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid activity filters' });
    return;
  }
  res.json(
    ListActivityResponse.parse(
      await listOwnerActivity(userId(req)!, parsed.data),
    ),
  );
});

router.post('/glyph/activity/read', async (req, res): Promise<void> => {
  const ownerId = userId(req)!;
  await withOwnerTransaction(ownerId, (db) =>
    db
      .update(glyphEvents)
      .set({ read: true })
      .where(
        inArray(
          glyphEvents.messageId,
          db
            .select({ id: glyphMessages.id })
            .from(glyphMessages)
            .where(eq(glyphMessages.ownerId, ownerId)),
        ),
      ),
  );
  res.json({ ok: true });
});

export default router;
