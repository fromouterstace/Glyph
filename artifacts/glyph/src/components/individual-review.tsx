import type { GetIndividualSequence200 } from '@workspace/api-client-react';
import { Caveat } from '@/components/bits';
import {
  ApprovalBar,
  ApprovedNotice,
  ReviewMessages,
} from '@/components/individual-review/approval-controls';
import {
  ResearchPanel,
  ReviewHeader,
} from '@/components/individual-review/research-panel';
import { StepEditor } from '@/components/individual-review/step-editor';
import { useIndividualReview } from '@/hooks/use-individual-review';
import { fullName } from '@/lib/individual-sequences';

export function IndividualReview({ data }: { data: GetIndividualSequence200 }) {
  const review = useIndividualReview(data);
  const { draft, batchStatus } = review;
  const locked = review.approved || review.busy;

  return (
    <div className="rise space-y-4" data-testid={`review-${draft.id}`}>
      <ReviewHeader
        draft={draft}
        batchStatus={batchStatus}
        revision={review.visibleRevision}
      />
      <ResearchPanel draft={draft} />
      <Caveat>
        Times are the lead's local time. Steps default to 7:31 a.m. every day;
        follow-ups keep step 1's subject in the same thread. Autoscale sleep and
        pacing of 1 send per minute (100-day window) mean exact send times are
        not guaranteed.
      </Caveat>
      {review.stale && review.dirty && (
        <p
          className="border border-primary/40 bg-primary/5 px-3 py-2 text-xs"
          data-testid="text-stale"
        >
          A newer revision ({draft.revision}) exists on the server. Your edits
          are kept; saving will be rejected if revisions conflict.
        </p>
      )}
      <StepEditor
        steps={review.visibleSteps}
        disabled={locked}
        onChange={review.change}
      />
      <ReviewMessages problem={review.problem} note={review.visibleNote} />
      {review.approved ? (
        <ApprovedNotice draft={draft} />
      ) : (
        <ApprovalBar
          name={fullName(draft)}
          revision={review.visibleRevision}
          consent={review.visibleConsent}
          setConsent={review.updateConsent}
          dirty={review.dirty}
          busy={review.busy}
          saving={review.edit.isPending}
          approving={review.approve.isPending}
          blocker={review.blocker}
          onSave={() => void review.save()}
          onApprove={() => void review.approveSaved()}
        />
      )}
    </div>
  );
}
