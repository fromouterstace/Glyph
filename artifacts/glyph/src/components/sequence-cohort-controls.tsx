import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetSequenceGroupQueryKey,
  getListSequenceGroupsQueryKey,
  getListSequencesQueryKey,
  useControlSequenceGroup,
  type SequenceCohortControlResult,
  type SequenceGroup,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

type Action = 'start' | 'stop';

function resultText(result: SequenceCohortControlResult) {
  const verb = result.action === 'start' ? 'started' : 'stopped';
  const enrollmentVerb = result.action === 'start' ? 'resumed' : 'paused';
  return `Cohort ${verb}: ${result.updatedSequences} sequences updated and ${result.updatedEnrollments} enrollments ${enrollmentVerb}. ${result.skippedArchivedSequences} archived sequences skipped; ${result.skippedNeedsAttention} uncertain enrollments remain held for review; ${result.leftProcessing} sends were already in progress.`;
}

function CohortControlConfirmation({
  action,
  groupName,
  pending,
  onClose,
  onConfirm,
}: {
  action: Action;
  groupName: string;
  pending: boolean;
  onClose: () => void;
  onConfirm: (action: Action) => void;
}) {
  const starting = action === 'start';

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {starting ? `Start "${groupName}"?` : `Stop "${groupName}"?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {starting
              ? 'This activates eligible member sequences and resumes their paused enrollments. Due emails may be sent automatically under the existing pacing. Enrollments needing attention remain stopped, and this does not approve drafts or add recipients.'
              : 'This pauses eligible member sequences and active enrollments. Processing sends cannot be recalled and may still be submitted to Gmail. Replies, completed enrollments, cancellations, and sends needing attention are unchanged.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            data-testid="button-confirm-cohort-control"
            disabled={pending}
            onClick={() => onConfirm(action)}
          >
            {pending ? 'Applying…' : starting ? 'Start cohort' : 'Stop cohort'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function SequenceCohortControls({
  group,
  statusCounts,
}: {
  group: SequenceGroup;
  statusCounts: Record<string, number>;
}) {
  const queryClient = useQueryClient();
  const control = useControlSequenceGroup();
  const [confirm, setConfirm] = useState<Action | null>(null);
  const [message, setMessage] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const unfinished =
    (statusCounts.active ?? 0) +
    (statusCounts.paused ?? 0) +
    (statusCounts.processing ?? 0);

  if (group.reportType !== 'cohort' || unfinished === 0) return null;

  function apply(action: Action) {
    setMessage(null);
    control.mutate(
      { id: group.id, data: { action } },
      {
        onSuccess: (result) => {
          setMessage({ ok: true, text: resultText(result) });
          void queryClient.invalidateQueries({
            queryKey: getGetSequenceGroupQueryKey(group.id),
          });
          void queryClient.invalidateQueries({
            queryKey: getListSequenceGroupsQueryKey(),
          });
          void queryClient.invalidateQueries({
            queryKey: getListSequencesQueryKey(),
          });
        },
        onError: (error) => setMessage({ ok: false, text: errorText(error) }),
      },
    );
  }

  return (
    <section
      className="flex flex-wrap items-center justify-between gap-3 border border-border bg-card p-4"
      data-testid="cohort-controls"
    >
      <div className="space-y-1">
        <h2 className="font-semibold">Cohort sending</h2>
        <p className="text-xs text-muted-foreground">
          Start resumes eligible paused enrollments. Stop pauses active
          enrollments. Emails already being submitted to Gmail may still send.
        </p>
        {message && (
          <p
            role={message.ok ? 'status' : 'alert'}
            data-testid="text-cohort-control-result"
            className={
              message.ok ? 'text-xs text-primary' : 'text-xs text-destructive'
            }
          >
            {message.text}
          </p>
        )}
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          data-testid="button-start-cohort"
          disabled={control.isPending}
          onClick={() => setConfirm('start')}
          className="rounded-sm bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          Start cohort
        </button>
        <button
          type="button"
          data-testid="button-stop-cohort"
          disabled={control.isPending}
          onClick={() => setConfirm('stop')}
          className="rounded-sm border border-border bg-card px-3 py-2 text-xs font-semibold hover:border-foreground/40 disabled:opacity-50"
        >
          Stop cohort
        </button>
      </div>
      {confirm && (
        <CohortControlConfirmation
          action={confirm}
          groupName={group.name}
          pending={control.isPending}
          onClose={() => setConfirm(null)}
          onConfirm={(action) => {
            apply(action);
            setConfirm(null);
          }}
        />
      )}
    </section>
  );
}
