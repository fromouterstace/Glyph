import { and, eq } from 'drizzle-orm';
import { glyphMessages, type GlyphMessage } from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { userGmailRequest } from './gmail';
import { confirmSentMessage } from './message-lifecycle';
import { logger, logSafeError } from './logger';
import type { prepareWebSend } from './prepare-web-send';

type Payload = Awaited<ReturnType<typeof prepareWebSend>>['payload'];

/** One provider submission after a durable draft claim. Never retries writes. */
export async function submitClaimedWebSend(
  message: GlyphMessage,
  payload: Payload,
) {
  const { ownerId, id } = message;
  try {
    const response = await userGmailRequest(ownerId, '/messages/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const status =
        response.status >= 400 && response.status < 500
          ? 'failed'
          : 'uncertain';
      await withOwnerTransaction(ownerId, (tx) =>
        tx
          .update(glyphMessages)
          .set({ status })
          .where(
            and(
              eq(glyphMessages.id, id),
              eq(glyphMessages.ownerId, ownerId),
              eq(glyphMessages.status, 'sending'),
            ),
          ),
      );
      return {
        ok: false,
        error:
          status === 'failed'
            ? `Gmail rejected this email (${response.status}). Check the connection and recipient, then edit/save the draft.`
            : 'Gmail send status is uncertain. Check Sent before sending a new message.',
      };
    }
    const sent = (await response.json()) as { id?: string };
    if (!sent.id) throw new Error('Gmail returned no message ID');
    const confirmed = await confirmSentMessage(message, {
      gmailId: sent.id,
      sentAt: new Date(Date.now()),
      source: 'Gmail',
      expectedStatuses: ['sending'],
    });
    if (!confirmed) throw new Error('Send confirmation could not be persisted');
    return { ok: true, error: undefined };
  } catch (error) {
    logSafeError(logger, error, 'Send response uncertain');
    await withOwnerTransaction(ownerId, (tx) =>
      tx
        .update(glyphMessages)
        .set({ status: 'uncertain' })
        .where(
          and(
            eq(glyphMessages.id, id),
            eq(glyphMessages.ownerId, ownerId),
            eq(glyphMessages.status, 'sending'),
          ),
        ),
    );
    return {
      ok: false,
      error:
        'The Gmail response was interrupted. Check Gmail Sent. Glyph will not automatically resend this email.',
    };
  }
}
