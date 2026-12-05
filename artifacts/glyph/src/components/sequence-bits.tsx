import { cn } from '@/lib/utils';
import type { SequenceStatus } from '@workspace/api-client-react';
import { MAX_LIFETIME_ENROLLMENTS, sequenceTone } from '@/lib/sequences';

export function SequenceStatusTag({ status }: { status: SequenceStatus }) {
  return (
    <span
      data-testid="status-sequence"
      className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground"
    >
      <span className={cn('size-2 rounded-[1px]', sequenceTone[status])} />
      {status}
    </span>
  );
}

export function AutomationNotice() {
  return (
    <ul
      data-testid="text-sequence-rules"
      className="grid gap-x-6 gap-y-1.5 border-l-2 border-primary bg-primary/5 px-4 py-3 text-xs leading-relaxed text-foreground/80 md:grid-cols-2"
    >
      <li>Only enroll people you have permission to contact.</li>
      <li>Sends require a connected Gmail account with send permission.</li>
      <li>A reply to any step stops every later step for that person.</li>
      <li>
        Follow-ups reply to each recipient’s first sequence email and keep its
        subject. Each recipient has a separate conversation; already-delivered
        emails are not regrouped.
      </li>
      <li>
        New emails track pixel loads, link requests and matched replies per
        step. These signals do not prove a person read the email. Open a sent
        step in enrollment history to view its activity.
      </li>
      <li>
        An already-processing email may still send; submitted emails cannot be
        recalled. Times are targets, not guarantees, and need the server
        running.
      </li>
      <li data-testid="text-sequence-pacing">
        Safety pacing: at most 1 email per minute and 1,500 per rolling 24 hours
        per sender, so sends may queue later than scheduled.
      </li>
      <li>
        No per-account sequence-count cap; each sequence allows{' '}
        {MAX_LIFETIME_ENROLLMENTS.toLocaleString()} lifetime enrollments,
        history included.
      </li>
      <li className="md:col-span-2" data-testid="text-preview-limit">
        In Preview you can write sequences, but enrolling returns an error
        because automated mail only runs in the published app. Drafts and
        contacts are not copied there.
      </li>
    </ul>
  );
}
