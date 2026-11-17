import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Archive, Pause, Play } from 'lucide-react';
import {
  getGetSequenceQueryKey,
  getListSequencesQueryKey,
  useUpdateSequence,
  type Sequence,
  type SequenceUpdateStatus,
} from '@workspace/api-client-react';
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
import { errorText } from '@/lib/glyph';

const btn =
  'inline-flex items-center gap-1.5 rounded-sm border px-3 py-1.5 text-xs font-semibold disabled:opacity-50';

export function SequenceControls({ sequence }: { sequence: Sequence }) {
  const qc = useQueryClient();
  const update = useUpdateSequence();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function set(status: SequenceUpdateStatus) {
    setError(null);
    update.mutate(
      { id: sequence.id, data: { status } },
      {
        onSuccess: (next) => {
          qc.setQueryData(
            getGetSequenceQueryKey(sequence.id),
            (old: unknown) =>
              old && typeof old === 'object'
                ? { ...(old as object), sequence: next }
                : old,
          );
          void qc.invalidateQueries({ queryKey: getListSequencesQueryKey() });
        },
        onError: (e) => setError(errorText(e)),
      },
    );
  }

  if (sequence.status === 'archived')
    return (
      <p className="text-xs text-muted-foreground" data-testid="text-archived">
        Archived sequences cannot be reactivated.
      </p>
    );
  const busy = update.isPending;
  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex flex-wrap gap-2">
        {sequence.status === 'paused' ? (
          <button
            data-testid="button-activate-sequence"
            disabled={busy}
            onClick={() => set('active')}
            className={
              btn +
              ' border-primary bg-primary text-primary-foreground hover:bg-primary/90'
            }
          >
            <Play className="size-3.5" /> Activate
          </button>
        ) : (
          <button
            data-testid="button-pause-sequence"
            disabled={busy}
            onClick={() => set('paused')}
            className={
              btn + ' border-border bg-card hover:border-foreground/40'
            }
          >
            <Pause className="size-3.5" /> Pause
          </button>
        )}
        <button
          data-testid="button-archive-sequence"
          disabled={busy}
          onClick={() => setConfirm(true)}
          className={
            btn +
            ' border-border bg-card text-destructive hover:border-destructive/50'
          }
        >
          <Archive className="size-3.5" /> Archive
        </button>
      </div>
      {error && (
        <p
          role="alert"
          className="text-xs text-destructive"
          data-testid="text-sequence-control-error"
        >
          {error}
        </p>
      )}
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive "{sequence.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              Archiving is permanent: the sequence cannot be reactivated and no
              new contacts can be enrolled. Emails already submitted to Gmail
              cannot be recalled.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-archive-cancel">
              Keep sequence
            </AlertDialogCancel>
            <AlertDialogAction
              data-testid="button-archive-confirm"
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => set('archived')}
            >
              Archive permanently
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
