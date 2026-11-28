import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'wouter';
import {
  getGetSequenceQueryKey,
  useUpdateSequenceEnrollment,
  type SequenceEnrollment,
} from '@workspace/api-client-react';
import { Avatar, EmptyState } from '@/components/bits';
import { cn } from '@/lib/utils';
import { errorText, stamp } from '@/lib/glyph';
import {
  enrollmentActions,
  enrollmentLabel,
  enrollmentTone,
  type EnrollmentAction,
} from '@/lib/sequences';

const actionLabel: Record<EnrollmentAction, string> = {
  active: 'Resume',
  paused: 'Pause',
  cancelled: 'Cancel',
};

function Row({
  e,
  sequenceId,
  readOnly,
}: {
  e: SequenceEnrollment;
  sequenceId: string;
  readOnly: boolean;
}) {
  const qc = useQueryClient();
  const update = useUpdateSequenceEnrollment();
  const [error, setError] = useState<string | null>(null);
  const done = Math.min(e.nextStep, e.stepCount);
  const name = e.contactName || e.contactEmail;
  function act(status: EnrollmentAction) {
    setError(null);
    update.mutate(
      { id: e.id, data: { status } },
      {
        onSuccess: () =>
          void qc.invalidateQueries({
            queryKey: getGetSequenceQueryKey(sequenceId),
          }),
        onError: (err) => setError(errorText(err)),
      },
    );
  }
  return (
    <li
      data-testid={`row-enrollment-${e.id}`}
      className="grid gap-2 px-4 py-3 md:grid-cols-[1.3fr_1fr_1.2fr_auto] md:items-center md:gap-4"
    >
      <div className="flex min-w-0 items-center gap-3">
        <Avatar name={e.contactName} email={e.contactEmail} />
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{name}</div>
          <div className="truncate font-mono text-[11px] text-muted-foreground">
            {e.contactEmail}
          </div>
          {e.experimentVariant && (
            <p
              className="text-xs text-muted-foreground"
              data-testid={`text-enrollment-variant-${e.id}`}
            >
              Variant {e.experimentVariant} · all steps
            </p>
          )}
        </div>
      </div>
      <div>
        <span
          data-testid={`status-enrollment-${e.id}`}
          className="inline-flex items-center gap-1.5 text-xs font-medium"
        >
          <span
            className={cn('size-2 rounded-[1px]', enrollmentTone[e.status])}
          />
          {enrollmentLabel[e.status]}
        </span>
        <div
          className="mt-1 flex gap-0.5"
          aria-label={`${done} of ${e.stepCount} steps sent`}
          role="img"
        >
          {Array.from({ length: e.stepCount }).map((_, i) => (
            <span
              key={i}
              className={cn(
                'h-1.5 w-3 rounded-[1px]',
                i < done ? 'bg-primary' : 'bg-muted',
              )}
            />
          ))}
        </div>
      </div>
      <div className="min-w-0 space-y-1 text-xs">
        {(e.status === 'active' || e.status === 'paused') && (
          <div className="font-mono text-[11px] text-muted-foreground">
            Step {e.nextStep + 1} due {stamp(e.nextAt)}
          </div>
        )}
        {e.attempts.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {e.attempts.map((a) => (
              <Link
                key={a.messageId + a.step}
                href={`/emails/${a.messageId}`}
                data-testid={`link-attempt-${e.id}-${a.step}`}
                className="rounded-sm border border-border px-1.5 py-0.5 font-mono text-[10px] hover:border-primary hover:text-primary"
              >
                Step {a.step + 1} {a.status}
              </Link>
            ))}
          </div>
        )}
        {e.lastError && (
          <p
            className="text-destructive"
            data-testid={`text-enrollment-error-${e.id}`}
          >
            {e.lastError}
          </p>
        )}
        {e.status === 'needs_attention' && (
          <p className="text-muted-foreground">
            Delivery is uncertain, so Glyph will not retry. Check Emails before
            contacting again.
          </p>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </div>
      <div className="flex gap-1.5 md:justify-end">
        {(readOnly ? [] : enrollmentActions(e.status)).map((s) => (
          <button
            key={s}
            data-testid={`button-enrollment-${s}-${e.id}`}
            disabled={update.isPending}
            onClick={() => act(s)}
            aria-label={`${actionLabel[s]} ${name}`}
            className={cn(
              'rounded-sm border border-border bg-card px-2 py-1 text-[11px] font-medium hover:border-foreground/40 disabled:opacity-50',
              s === 'cancelled' &&
                'text-destructive hover:border-destructive/50',
            )}
          >
            {actionLabel[s]}
          </button>
        ))}
      </div>
    </li>
  );
}

export function SequenceEnrollments({
  sequenceId,
  enrollments,
  readOnly = false,
}: {
  sequenceId: string;
  enrollments: SequenceEnrollment[];
  readOnly?: boolean;
}) {
  if (!enrollments.length)
    return (
      <EmptyState
        title="Nobody enrolled yet"
        body={
          readOnly ? (
            'This shared sequence has no enrollments. Only its owner can add recipients.'
          ) : (
            <>
              Activate this sequence, then select people on the{' '}
              <Link href="/contacts" className="text-primary underline">
                Contacts
              </Link>{' '}
              page and choose Enroll contacts.
            </>
          )
        }
      />
    );
  return (
    <ul className="divide-y divide-border" data-testid="list-enrollments">
      {enrollments.map((e) => (
        <Row key={e.id} e={e} sequenceId={sequenceId} readOnly={readOnly} />
      ))}
    </ul>
  );
}
