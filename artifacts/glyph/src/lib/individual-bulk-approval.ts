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
  failures: { candidate: ApprovalCandidate; error: unknown }[];
};

/** A rejection response differs from a request that may have committed. */
export function approvalOutcomeUncertain(error: unknown) {
  const status = (error as { status?: number } | null)?.status;
  return !(status && status >= 400 && status < 500 && status !== 408);
}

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

/** Attempt every saved candidate once, recording failures without blocking later
 * drafts. Manual stop applies between requests; in-flight work cannot be recalled. */
export async function approveCandidateSnapshot(
  candidates: ApprovalCandidate[],
  stopped: () => boolean,
  onProgress: (completed: number) => void,
): Promise<BulkApprovalResult> {
  const result: BulkApprovalResult = {
    approved: 0,
    alreadyApproved: 0,
    remaining: candidates.length,
    failures: [],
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
    } catch (error) {
      result.failures.push({ candidate, error });
    }
    result.remaining--;
    onProgress(candidates.length - result.remaining);
  }
  return result;
}
