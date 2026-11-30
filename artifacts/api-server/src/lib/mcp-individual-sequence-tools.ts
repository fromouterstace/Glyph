import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  individualBatchInput,
  individualStageInput,
  IndividualSequenceError,
} from './individual-sequence-policy';
import {
  startIndividualBatch,
  stageIndividualDrafts,
  completeIndividualBatch,
} from './individual-sequence-intake';

const annotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};
function stagedOperation(work: (input: unknown) => Promise<unknown>) {
  return async (input: unknown) => {
    try {
      return {
        content: [
          { type: 'text' as const, text: JSON.stringify(await work(input)) },
        ],
      };
    } catch (error) {
      return {
        isError: true,
        content: [
          {
            type: 'text' as const,
            text:
              error instanceof IndividualSequenceError
                ? error.message
                : 'Draft intake was not confirmed. Check Salesforce eligibility and batch status before retrying the same batch key.',
          },
        ],
      };
    }
  };
}
export function registerIndividualSequenceTools(
  server: McpServer,
  userId: string,
) {
  server.registerTool(
    'start_individual_sequence_batch',
    {
      title: 'Start individual sequence draft batch',
      annotations,
      description:
        'Declare up to 200 distinct Salesforce Lead IDs in one organization using a stable externalId UUID. This only opens a private draft batch for the designated reviewer, never enrolls or sends. Retry the same externalId with the identical manifest to recover.',
      inputSchema: individualBatchInput,
    },
    stagedOperation((input) => startIndividualBatch(userId, input)),
  );
  server.registerTool(
    'stage_individual_sequences',
    {
      title: 'Stage personalized individual sequences',
      annotations,
      description:
        'Push 1–10 separate Salesforce Lead drafts per call, each with 1–12 fully resolved subject/body steps, delayDays, and optional attributed research notes/HTTPS sources. The first delayDays is days after the next 7:31 local slot; later delays are calendar days after the preceding step, minimum one day. Exact retries are safe. Leads must match the batch manifest and current eligible Salesforce records. Nothing is enrolled or sent. Call complete_individual_sequence_batch after ALL manifested Leads have been staged.',
      inputSchema: individualStageInput,
    },
    stagedOperation((input) => stageIndividualDrafts(userId, input)),
  );
  server.registerTool(
    'complete_individual_sequence_batch',
    {
      title: 'Complete individual draft batch',
      annotations,
      description:
        'Complete only when every manifested Salesforce Lead has a staged draft. Queues one email and one Slack review notification; no recipient copy in notifications. Stacy must review and approve each exact revision in Glyph before any enrollment. Retry safely; this never approves, enrolls, sends sequence email, or deletes.',
      inputSchema: z.object({ batchId: z.string().uuid() }).strict(),
    },
    stagedOperation((input) =>
      completeIndividualBatch(
        userId,
        z.object({ batchId: z.string().uuid() }).parse(input).batchId,
      ),
    ),
  );
}
