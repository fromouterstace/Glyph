import { and, eq, inArray, lt, or } from 'drizzle-orm';
import {
  db,
  glyphIndividualBatches as batches,
  glyphIndividualNotifications as notifications,
} from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { requireIndividualReviewer } from './individual-sequence-access';
import { INDIVIDUAL_REVIEWER_EMAIL } from './individual-sequence-policy';
import {
  userMailboxEmail,
  userGmailRequest,
  mimeMessage,
  escapeHtml,
  findSentMessage,
} from './gmail';
import {
  resolveSlackDestination,
  verifySlackDestination,
  postSlackActivity,
} from './slack-provider';
import { withinDeadline } from './alert-policy';
import { logger, logSafeError } from './logger';

type Notification = typeof notifications.$inferSelect;
async function finish(
  row: Notification,
  status: string,
  providerId?: string,
  lastError: string | null = null,
) {
  await db
    .update(notifications)
    .set({
      status,
      providerId: providerId ?? null,
      lastError,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(notifications.id, row.id),
        eq(notifications.ownerId, row.ownerId),
        inArray(notifications.status, ['pending', 'sending', 'uncertain']),
      ),
    );
}
async function reconcile(row: Notification) {
  // Never retry an external write after a lost response or process interruption.
  const providerId =
    row.channel === 'email'
      ? await withinDeadline(
          findSentMessage(
            row.ownerId,
            `individual-review-${row.id}@glyph.mail`,
          ),
        )
      : null;
  await finish(
    row,
    providerId ? 'sent' : 'uncertain',
    providerId ?? undefined,
    providerId
      ? null
      : 'Delivery could not be confirmed. No automatic resend was attempted.',
  );
}

async function claimNotification(row: Notification) {
  return withOwnerTransaction(row.ownerId, async (tx) => {
    // Use the same batch lock as archiving. Once archive commits, even a
    // worker holding an old pending row cannot claim an external alert send.
    const [batch] = await tx
      .select({ archivedAt: batches.archivedAt })
      .from(batches)
      .where(and(eq(batches.id, row.batchId), eq(batches.ownerId, row.ownerId)))
      .for('update');
    if (!batch || batch.archivedAt) return false;
    const claimed = await tx
      .update(notifications)
      .set({ status: 'sending', updatedAt: new Date() })
      .where(
        and(
          eq(notifications.id, row.id),
          eq(notifications.ownerId, row.ownerId),
          eq(notifications.status, 'pending'),
        ),
      )
      .returning({ id: notifications.id });
    return claimed.length > 0;
  });
}

export async function deliverIndividualReviewNotification(row: Notification) {
  await requireIndividualReviewer(row.ownerId);
  if (row.status !== 'pending') {
    await reconcile(row);
    return;
  }
  // All preflight reads happen before claiming a write, so failed setup is
  // distinguishable from an uncertain external submission.
  const { MCP_PUBLIC_ORIGIN } = await import('./mcp-oauth');
  const reviewUrl = new URL('/sequences/individual', MCP_PUBLIC_ORIGIN).href;
  const body = `Claude has completed an individual lead sequence batch in Glyph.\n\nReview and edit every lead's copy and schedule, then approve each saved revision before it can send.\n\n${reviewUrl}\n\nBatch: ${row.batchId}\nNothing has been enrolled or sent to these leads.`;
  let send: () => Promise<string>;
  if (row.channel === 'email') {
    const from = await withinDeadline(userMailboxEmail(row.ownerId));
    send = async () => {
      const response = await withinDeadline(
        userGmailRequest(row.ownerId, '/messages/send', {
          method: 'POST',
          body: JSON.stringify({
            raw: mimeMessage({
              from,
              to: INDIVIDUAL_REVIEWER_EMAIL,
              subject: 'Individual lead sequences are ready for your review',
              body,
              html: `<pre>${escapeHtml(body)}</pre>`,
              rfcMessageId: `individual-review-${row.id}@glyph.mail`,
            }),
          }),
        }),
      );
      if (!response.ok) throw new Error('Review email delivery not confirmed');
      const data = (await withinDeadline(response.json())) as { id?: string };
      if (!data.id) throw new Error('Review email confirmation missing');
      return data.id;
    };
  } else {
    const destination = await withinDeadline(resolveSlackDestination());
    await withinDeadline(
      verifySlackDestination(destination.teamId, destination.channelId),
    );
    send = () =>
      withinDeadline(postSlackActivity(destination.channelId, body, row.id));
  }
  if (!(await claimNotification(row))) return;
  let providerId: string;
  try {
    providerId = await send();
  } catch {
    await finish(
      row,
      'uncertain',
      undefined,
      'Delivery could not be confirmed. No automatic resend was attempted.',
    );
    return;
  }
  await finish(row, 'sent', providerId);
}

let running = false;
export async function processIndividualReviewNotifications() {
  if (process.env.NODE_ENV !== 'production' || running) return;
  running = true;
  try {
    const rows = await db
      .select()
      .from(notifications)
      .where(
        or(
          eq(notifications.status, 'pending'),
          and(
            inArray(notifications.status, ['sending', 'uncertain']),
            lt(notifications.updatedAt, new Date(Date.now() - 300_000)),
          ),
        ),
      )
      .limit(10);
    for (const row of rows) {
      try {
        await deliverIndividualReviewNotification(row);
      } catch (error) {
        logSafeError(
          logger,
          error,
          'Individual review notification failed',
          'warn',
        );
        if (row.status === 'pending')
          await db
            .update(notifications)
            .set({
              status: 'failed',
              lastError:
                'Check the reviewer identity and Gmail or Slack connection. No notification submission was confirmed.',
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(notifications.id, row.id),
                eq(notifications.ownerId, row.ownerId),
                eq(notifications.status, 'pending'),
              ),
            );
      }
    }
  } catch (error) {
    logSafeError(
      logger,
      error,
      'Individual review notification queue unavailable',
      'warn',
    );
  } finally {
    running = false;
  }
}
export function startIndividualReviewNotificationWorker() {
  if (process.env.NODE_ENV !== 'production') return () => {};
  const timer = setInterval(() => {
    void processIndividualReviewNotifications();
  }, 60_000);
  timer.unref();
  void processIndividualReviewNotifications();
  return () => clearInterval(timer);
}
