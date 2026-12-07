import { and, eq, isNull } from 'drizzle-orm';
import { Router } from 'express';
import { glyphLinks } from '@workspace/db';
import {
  GetMessageConversationParams,
  GetMessageConversationResponse,
  GetMessageResponse,
  GetOverviewResponse,
  ListMessageEventsParams,
  ListMessageEventsResponse,
  ListMessagesQueryParams,
  ListMessagesResponse,
} from '@workspace/api-zod';
import {
  getOwnerOverview,
  listMessageEvents,
  listOwnerMessages,
  messageLinkClickCounts,
  messageSignalSummary,
} from '../lib/glyph-queries';
import { withOwnerTransaction } from '../lib/owner-database';
import { publicMessage } from '../lib/message-presentation';
import {
  conversationIdentity,
  getConversationMessages,
} from '../lib/conversation-queries';
import { ownMessage } from '../lib/glyph-message-view';
import { userId } from './glyph-route-context';

const router = Router();

router.get('/glyph/overview', async (req, res): Promise<void> => {
  res.json(GetOverviewResponse.parse(await getOwnerOverview(userId(req)!)));
});

router.get('/glyph/messages', async (req, res): Promise<void> => {
  const parsed = ListMessagesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid filters' });
    return;
  }
  res.json(
    ListMessagesResponse.parse(
      await listOwnerMessages(userId(req)!, parsed.data),
    ),
  );
});

router.get(
  '/glyph/messages/:id/conversation/:offset',
  async (req, res): Promise<void> => {
    const parsed = GetMessageConversationParams.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid conversation page' });
      return;
    }
    const page = await getConversationMessages(
      userId(req)!,
      parsed.data.id,
      parsed.data.offset,
    );
    if (!page) {
      res.status(404).json({ error: 'Email not found' });
      return;
    }
    res.json(GetMessageConversationResponse.parse(page));
  },
);

router.get('/glyph/messages/:id', async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const ownerId = userId(req);
  const message = ownerId ? await ownMessage(ownerId, id) : undefined;
  if (!message) {
    res.status(404).json({ error: 'Email not found' });
    return;
  }
  const [summary, links, clicksByUrl, conversation] = await Promise.all([
    messageSignalSummary(ownerId!, id),
    withOwnerTransaction(ownerId!, (db) =>
      db
        .select()
        .from(glyphLinks)
        .where(and(eq(glyphLinks.messageId, id), isNull(glyphLinks.retiredAt))),
    ),
    messageLinkClickCounts(ownerId!, id),
    conversationIdentity(ownerId!, id),
  ]);
  res.json(
    GetMessageResponse.parse({
      message: { ...publicMessage(message, summary), ...conversation },
      links: links.map((link) => ({
        id: link.id,
        url: link.url,
        clicks: clicksByUrl.get(link.url) ?? 0,
      })),
    }),
  );
});

router.get(
  '/glyph/messages/:id/events/:offset',
  async (req, res): Promise<void> => {
    const parsed = ListMessageEventsParams.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid signal-history page' });
      return;
    }
    const page = await listMessageEvents(
      userId(req)!,
      parsed.data.id,
      parsed.data.offset,
    );
    if (!page) {
      res.status(404).json({ error: 'Email not found' });
      return;
    }
    res.json(ListMessageEventsResponse.parse(page));
  },
);

export default router;
