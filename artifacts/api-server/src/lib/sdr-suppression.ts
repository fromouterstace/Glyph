import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  glyphSalesforceCrmRecords as records,
  glyphSalesforceCrmSync as sync,
} from '@workspace/db';
import type { OwnerTransaction } from './owner-database';
import { SequenceError } from './sequences';

// The connected Salesforce organization's last-known opt-out survives record
// unavailability/conversion. This is not a claim of live provider freshness or
// a separate global one-click unsubscribe registry.
export async function assertSdrRecipientsAllowed(
  tx: OwnerTransaction,
  emails: string[],
) {
  const [blocked] = await tx
    .select({ email: records.email })
    .from(records)
    .innerJoin(
      sync,
      and(
        eq(sync.objectType, 'Lead'),
        eq(sync.organizationId, records.organizationId),
      ),
    )
    .where(
      and(
        eq(records.objectType, 'Lead'),
        eq(records.optedOut, true),
        inArray(
          sql`lower(${records.email})`,
          emails.map((email) => email.toLowerCase()),
        ),
      ),
    )
    .limit(1);
  if (blocked)
    throw new SequenceError(
      409,
      `${blocked.email} has a recorded Salesforce email opt-out. Remove this recipient before approving or enrolling.`,
    );
}
