import { z } from 'zod';
import {
  individualBatchInput,
  individualStageInput,
} from './individual-sequence-policy';
import {
  startIndividualBatch,
  stageIndividualDrafts,
  completeIndividualBatch,
} from './individual-sequence-intake';

export async function importIndividualDrafts(ownerId: string, value: unknown) {
  // Batch validation is strict; separate envelope fields before parsing it.
  const envelope = z
    .object({
      externalId: z.unknown(),
      batchName: z.unknown().optional(),
      organizationId: z.unknown(),
      leadIds: z.unknown(),
      drafts: individualStageInput.shape.drafts,
      complete: z.boolean(),
    })
    .strict()
    .parse(value);
  const batchInput = individualBatchInput.parse({
    externalId: envelope.externalId,
    ...(envelope.batchName === undefined
      ? {}
      : { batchName: envelope.batchName }),
    organizationId: envelope.organizationId,
    leadIds: envelope.leadIds,
  });
  individualStageInput.parse({
    batchId: batchInput.externalId,
    drafts: envelope.drafts,
  });
  const batch = await startIndividualBatch(ownerId, batchInput);
  const staged = await stageIndividualDrafts(ownerId, {
    batchId: batch.id,
    drafts: envelope.drafts,
  });
  if (envelope.complete) await completeIndividualBatch(ownerId, batch.id);
  return { ...staged, complete: envelope.complete };
}
