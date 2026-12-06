import { and, eq, inArray, lt, lte } from 'drizzle-orm';
import {
  db,
  glyphEvents,
  glyphMessages,
  glyphSettings,
  glyphSalesforceCalendarClickDeliveries as deliveries,
  glyphSalesforceCalendarClickSettings as settings,
  type SalesforceCalendarClickDelivery,
} from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import {
  isCalendarClickUrl,
  singleRecipientEmail,
} from './salesforce-calendar-click-policy';

export type PendingSalesforceCalendarClick = {
  delivery: SalesforceCalendarClickDelivery;
  event: typeof glyphEvents.$inferSelect;
  message: typeof glyphMessages.$inferSelect;
};

export function pendingSalesforceCalendarClicks() {
  return db
    .select({ delivery: deliveries, event: glyphEvents, message: glyphMessages })
    .from(deliveries)
    .innerJoin(glyphEvents, eq(glyphEvents.id, deliveries.eventId))
    .innerJoin(glyphMessages, eq(glyphMessages.id, deliveries.messageId))
    .where(
      and(
        inArray(deliveries.status, ['pending', 'uncertain']),
        lte(deliveries.nextAt, new Date()),
      ),
    )
    .orderBy(deliveries.nextAt, deliveries.messageId)
    .limit(25);
}

export async function claimSalesforceCalendarClick(
  row: SalesforceCalendarClickDelivery,
) {
  return withOwnerTransaction(row.ownerId, async (tx) => {
    const [config] = await tx
      .select()
      .from(settings)
      .where(eq(settings.ownerId, row.ownerId))
      .for('update');
    const [mailConfig] = await tx
      .select()
      .from(glyphSettings)
      .where(eq(glyphSettings.ownerId, row.ownerId))
      .for('update');
    const [event] = await tx
      .select({ event: glyphEvents, message: glyphMessages })
      .from(glyphEvents)
      .innerJoin(glyphMessages, eq(glyphMessages.id, glyphEvents.messageId))
      .where(
        and(
          eq(glyphEvents.id, row.eventId),
          eq(glyphMessages.id, row.messageId),
          eq(glyphMessages.ownerId, row.ownerId),
          eq(glyphMessages.status, 'sent'),
          eq(glyphEvents.type, 'click'),
          eq(glyphEvents.automated, false),
        ),
      );
    const current =
      !!config?.enabled &&
      config.consentId === row.consentId &&
      config.organizationId === row.organizationId &&
      config.userId === row.userId &&
      !!mailConfig?.emailAlerts &&
      mailConfig.emailAlertsSince?.getTime() ===
        row.emailConsentAt.getTime() &&
      !!mailConfig.alertMailbox &&
      !!event &&
      !!config.enabledSince &&
      event.event.occurredAt >= config.enabledSince &&
      isCalendarClickUrl(event.event.url, config.url);
    if (!current) {
      await tx
        .update(deliveries)
        .set({
          status: 'suppressed',
          errorCode: 'consent_or_link_changed',
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(deliveries.messageId, row.messageId),
            inArray(deliveries.status, ['pending', 'uncertain']),
          ),
        );
      return false;
    }
    if (event.message.status !== 'sent') {
      if (event.message.status === 'failed') {
        await tx
          .update(deliveries)
          .set({
            status: 'suppressed',
            errorCode: 'send_not_confirmed',
            updatedAt: new Date(),
          })
          .where(eq(deliveries.messageId, row.messageId));
      } else {
        await tx
          .update(deliveries)
          .set({ nextAt: new Date(Date.now() + 30_000), updatedAt: new Date() })
          .where(eq(deliveries.messageId, row.messageId));
      }
      return false;
    }
    if (!singleRecipientEmail(event.message)) {
      await tx
        .update(deliveries)
        .set({
          status: 'unmatched',
          errorCode: 'ambiguous_recipient',
          updatedAt: new Date(),
        })
        .where(eq(deliveries.messageId, row.messageId));
      return false;
    }
    if (row.attempts >= 8) {
      await tx
        .update(deliveries)
        .set({
          status: 'blocked',
          errorCode: 'attempt_limit',
          updatedAt: new Date(),
        })
        .where(eq(deliveries.messageId, row.messageId));
      return false;
    }
    const claimed = await tx
      .update(deliveries)
      .set({
        status: 'sending',
        attempts: row.attempts + 1,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(deliveries.messageId, row.messageId),
          inArray(deliveries.status, ['pending', 'uncertain']),
          lte(deliveries.nextAt, new Date()),
        ),
      )
      .returning({ messageId: deliveries.messageId });
    return claimed.length === 1;
  });
}

export async function storeSalesforceCalendarClickLead(
  messageId: string,
  leadId: string,
) {
  const rows = await db
    .update(deliveries)
    .set({ leadId, updatedAt: new Date() })
    .where(
      and(
        eq(deliveries.messageId, messageId),
        eq(deliveries.status, 'sending'),
      ),
    )
    .returning({ messageId: deliveries.messageId });
  return rows.length === 1;
}

export async function finishSalesforceCalendarClick(
  messageId: string,
  values: Partial<typeof deliveries.$inferInsert>,
) {
  const rows = await db
    .update(deliveries)
    .set({ ...values, updatedAt: new Date() })
    .where(
      and(
        eq(deliveries.messageId, messageId),
        eq(deliveries.status, 'sending'),
      ),
    )
    .returning({ messageId: deliveries.messageId });
  return rows.length === 1;
}

export async function deferSalesforceCalendarClick(
  row: SalesforceCalendarClickDelivery,
  status: 'pending' | 'uncertain' | 'blocked' | 'unmatched',
  errorCode: string,
  retryAfter = 60,
) {
  const attempts =
    status === 'pending' && errorCode === 'rate_limited'
      ? Math.max(0, row.attempts - 1)
      : row.attempts;
  await db
    .update(deliveries)
    .set({
      status,
      attempts,
      errorCode,
      nextAt: new Date(Date.now() + Math.max(1, retryAfter) * 1000),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(deliveries.messageId, row.messageId),
        eq(deliveries.status, 'sending'),
      ),
    );
}

export async function holdInterruptedSalesforceCalendarClicks() {
  await db
    .update(deliveries)
    .set({
      status: 'uncertain',
      errorCode: 'interrupted',
      nextAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(deliveries.status, 'sending'),
        lt(deliveries.updatedAt, new Date(Date.now() - 600_000)),
      ),
    );
}

export async function suppressSalesforceCalendarClicks(ownerId: string) {
  await db
    .update(deliveries)
    .set({
      status: 'suppressed',
      errorCode: 'workflow_disabled',
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(deliveries.ownerId, ownerId),
        inArray(deliveries.status, ['pending', 'uncertain']),
      ),
    );
}
