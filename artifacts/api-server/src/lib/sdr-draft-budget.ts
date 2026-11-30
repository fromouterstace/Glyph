import { eq } from 'drizzle-orm';
import { glyphSdrAutomation as settings } from '@workspace/db';
import type { OwnerTransaction } from './owner-database';
import { SdrOutreachError } from './sdr-outreach-policy';

export async function reserveSdrGeneration(
  tx: OwnerTransaction,
  ownerId: string,
) {
  const [row] = await tx
    .select()
    .from(settings)
    .where(eq(settings.ownerId, ownerId))
    .for('update');
  if (!row || row.offering.trim().length < 30)
    throw new SdrOutreachError(
      409,
      'Save substantive offering context before generating outreach.',
    );
  const day = new Date().toISOString().slice(0, 10);
  const count = row.generationDay === day ? row.generationRequests : 0;
  if (count >= 20)
    throw new SdrOutreachError(
      429,
      'Daily draft-generation limit reached: 20 requests per owner per UTC day.',
    );
  await tx
    .update(settings)
    .set({ generationDay: day, generationRequests: count + 1 })
    .where(eq(settings.ownerId, ownerId));
  return row.offering;
}
