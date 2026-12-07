import { count, eq } from 'drizzle-orm';
import { glyphDeliveries, glyphSettings } from '@workspace/db';
import { defaultSettings } from './glyph-data';
import { withOwnerTransaction } from './owner-database';

export async function settingsFor(ownerId: string | null) {
  if (!ownerId) return { ...defaultSettings, readOnly: true };
  return withOwnerTransaction(ownerId, async (db) => {
    const [row] = await db
      .select()
      .from(glyphSettings)
      .where(eq(glyphSettings.ownerId, ownerId));
    const counts = await db
      .select({ status: glyphDeliveries.status, count: count() })
      .from(glyphDeliveries)
      .where(eq(glyphDeliveries.ownerId, ownerId))
      .groupBy(glyphDeliveries.status);
    const total = (status: string) =>
      counts.find((entry) => entry.status === status)?.count ?? 0;
    const emailAlertStatus = `${total('pending')} queued · ${total('sent')} confirmed sent · ${total('sending') + total('uncertain')} awaiting confirmation. Unconfirmed sends are checked in Gmail Sent and never automatically resent.`;
    return { ...(row ?? defaultSettings), emailAlertStatus, readOnly: false };
  });
}
