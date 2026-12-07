import { eq, inArray } from 'drizzle-orm';
import { Router } from 'express';
import { glyphEvents, glyphMessages } from '@workspace/db';
import {
  ListOutboundQueueQueryParams,
  ListOutboundQueueResponse,
  ListActivityQueryParams,
  ListActivityResponse,
} from '@workspace/api-zod';
import { withOwnerTransaction } from '../lib/owner-database';
import { listOwnerActivity } from '../lib/glyph-queries';
import { listOwnerOutboundQueue } from '../lib/outbound-queue';
import { IndividualSequenceError } from '../lib/individual-sequence-policy';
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

router.get(
  '/glyph/activity/outbound-queue',
  async (req, res): Promise<void> => {
    const parsed = ListOutboundQueueQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid outbound queue page' });
      return;
    }
    try {
      res.json(
        ListOutboundQueueResponse.parse(
          await listOwnerOutboundQueue(userId(req)!, parsed.data),
        ),
      );
    } catch (error) {
      console.error('outbound queue test trace', error);
      if (error instanceof IndividualSequenceError && error.status === 503) {
        res.status(503).json({
          error: 'Reviewer access could not be verified.',
        });
        return;
      }
      throw error;
    }
  },
);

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
