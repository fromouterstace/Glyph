import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { SequenceSnapshotStep } from '@workspace/db';

export const PAGE_SIZE = 50;
export const MAX_LIBRARY_TEXT_BYTES = 32 * 1024;
export const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

export const querySchema = z.object({
  query: z.string().trim().max(120).optional(),
  offset: z.number().int().min(0).max(100_000).optional(),
});
export const sequenceIdSchema = z.object({ id: z.string().uuid() });
export const documentIdSchema = z.object({ id: z.string().uuid() });

export function pageResult(value: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(value) }],
  };
}

export function safeRead<T>(handler: (input: T) => Promise<CallToolResult>) {
  return async (input: T): Promise<CallToolResult> => {
    try {
      return await handler(input);
    } catch {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: 'Glyph could not complete this read. Try again shortly.',
          },
        ],
      };
    }
  };
}

export function boundedSearch(value: string | undefined) {
  return value?.trim().slice(0, 120) ?? '';
}

export function safeCompany(company: {
  id: string;
  domain: string | null;
  name: string;
  website: string;
  contactCount: number;
}) {
  return {
    id: company.id,
    domain: company.domain,
    name: company.name,
    website: company.website,
    contactCount: company.contactCount,
  };
}

export function safeSequenceStep(step: SequenceSnapshotStep) {
  const copy = (value: {
    subject: string;
    body: string;
    bodyHtml?: string | null;
  }) => ({
    subject: value.subject.slice(0, 500),
    body: value.body.slice(0, 3_000),
  });
  return {
    delayHours: step.delayHours,
    ...copy(step),
    ...(step.variantB ? { variantB: copy(step.variantB) } : {}),
  };
}
