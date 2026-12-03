import {
  approveIndividualSequence,
  listIndividualSequences,
  type IndividualDraft,
} from '@workspace/api-client-react';

export type ApprovalCandidate = Pick<
  IndividualDraft,
  'id' | 'revision' | 'company' | 'email'
> & { stepCount: number };
export type BulkApprovalResult = {
  approved: number;
  alreadyApproved: number;
  remaining: number;
  failed?: ApprovalCandidate;
  error?: unknown;
};

/** Read every page before requesting consent. Never authorize unseen revisions. */
export async function loadApprovalCandidates(signal: AbortSignal) {
  const candidates: ApprovalCandidate[] = [];
  const seen = new Set<string>();
  let offset = 0;
  while (true) {
    const page = await listIndividualSequences(
      { status: 'pending_review', offset },
      { signal },
    );
    for (const draft of page.drafts) {
      if (draft.status !== 'pending_review' || seen.has(draft.id))
        throw new Error('The queue changed. Reload the approval list.');
      seen.add(draft.id);
      candidates.push({
        id: draft.id,
        revision: draft.revision,
        company: draft.company,
        email: draft.email,
        stepCount: draft.steps.length,
      });
    }
    if (page.nextOffset === null) return candidates;
    if (page.nextOffset <= offset || page.nextOffset > 20_000)
      throw new Error('The queue could not be fully loaded. Nothing approved.');
    offset = page.nextOffset;
  }
}

/** Sequential existing approvals retain all server guards; no mutation retries.
 * Stop applies between requests: an in-flight approval cannot be recalled. */
export async function approveCandidateSnapshot(
  candidates: ApprovalCandidate[],
  stopped: () => boolean,
  onProgress: (completed: number) => void,
): Promise<BulkApprovalResult> {
  const result: BulkApprovalResult = {
    approved: 0,
    alreadyApproved: 0,
    remaining: candidates.length,
  };
  for (const candidate of candidates) {
    if (stopped()) break;
    try {
      const response = await approveIndividualSequence(candidate.id, {
        revision: candidate.revision,
        permissionConfirmed: true,
      });
      if (response.alreadyApproved) result.alreadyApproved++;
      else result.approved++;
      result.remaining--;
      onProgress(candidates.length - result.remaining);
    } catch (error) {
      result.failed = candidate;
      result.error = error;
      break;
    }
  }
  return result;
}
