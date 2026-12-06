import { z } from 'zod';

export const INDIVIDUAL_REVIEWER_EMAIL = 'stacy@frevana.com';
export const individualLeadId = z
  .string()
  .regex(/^00Q[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/);
export const individualBatchInput = z
  .object({
    externalId: z.string().uuid(),
    batchName: z.string().trim().min(1).max(120).optional(),
    organizationId: z.string().regex(/^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/),
    leadIds: z.array(individualLeadId).min(1).max(200),
  })
  .strict()
  .refine(
    (value) =>
      new Set(value.leadIds.map((id) => id.slice(0, 15))).size ===
      value.leadIds.length,
    'Each Salesforce Lead must appear once.',
  );

const subject = z
  .string()
  .trim()
  .min(1)
  .max(998)
  .regex(/^[^\r\n\p{Cc}]+$/u);
const body = z
  .string()
  .trim()
  .min(1)
  .max(20_000)
  .refine((value) => !/\p{Cc}/u.test(value.replace(/[\t\r\n]/g, '')));
export const individualCopyInput = z
  .object({
    leadId: individualLeadId,
    researchSummary: z.string().trim().max(4_000).default(''),
    researchSources: z
      .array(
        z
          .string()
          .url()
          .max(2048)
          .refine((value) => {
            const url = new URL(value);
            return url.protocol === 'https:' && !url.username && !url.password;
          }),
      )
      .max(10)
      .default([]),
    steps: z
      .array(
        z
          .object({
            subject,
            body,
            delayDays: z.number().int().min(0).max(365),
          })
          .strict(),
      )
      .min(1)
      .max(12),
  })
  .strict();

export const individualStageInput = z
  .object({
    batchId: z.string().uuid(),
    drafts: z.array(individualCopyInput).min(1).max(10),
  })
  .strict()
  .refine(
    (value) =>
      new Set(value.drafts.map((draft) => draft.leadId.slice(0, 15))).size ===
      value.drafts.length,
    'Each Salesforce Lead must appear once per submission.',
  );

export const individualEditInput = z
  .object({
    revision: z.number().int().positive(),
    steps: z
      .array(
        z
          .object({
            subject,
            body,
            sendDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            sendTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
          })
          .strict(),
      )
      .min(1)
      .max(12),
  })
  .strict();
export const individualBulkScheduleInput = z
  .object({
    confirm: z.literal(true),
    steps: z
      .array(
        z
          .object({
            sendDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            sendTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
          })
          .strict(),
      )
      .length(3),
  })
  .strict();
export const individualStepTwoScheduleInput = z
  .object({
    confirm: z.literal(true),
    sendDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .strict();
export const individualBulkSignatureInput = z
  .object({ confirm: z.literal(true) })
  .strict();
export const individualApproveInput = z
  .object({
    revision: z.number().int().positive(),
    permissionConfirmed: z.literal(true),
  })
  .strict();

export class IndividualSequenceError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function assertIndividualRevision(
  draft: { revision: number; status: string },
  revision: number,
) {
  if (draft.status !== 'pending_review')
    throw new IndividualSequenceError(
      409,
      'This sequence has already been approved.',
    );
  if (draft.revision !== revision)
    throw new IndividualSequenceError(
      409,
      'This draft changed in another tab. Reload before continuing.',
    );
}
