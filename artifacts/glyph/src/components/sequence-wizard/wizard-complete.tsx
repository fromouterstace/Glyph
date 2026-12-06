import { Check, Link as LinkIcon } from 'lucide-react';
import { Link } from 'wouter';
import type { CreationMode } from '@/hooks/use-sequence-creation-wizard';

const linkClass =
  'mt-2 inline-flex items-center gap-1 text-sm font-semibold text-primary underline underline-offset-4';

function CompletionLink({
  mode,
  sequenceId,
}: {
  mode: CreationMode;
  sequenceId: string;
}) {
  if (mode === 'individual')
    return (
      <Link href="/sequences/individual" className={linkClass}>
        Open review queue <LinkIcon className="size-3.5" />
      </Link>
    );
  if (!sequenceId) return null;
  return (
    <Link href={`/sequences/${sequenceId}`} className={linkClass}>
      Open sequence <LinkIcon className="size-3.5" />
    </Link>
  );
}

export function WizardComplete({
  name,
  note,
  mode,
  sequenceId,
}: {
  name: string;
  note: string;
  mode: CreationMode;
  sequenceId: string;
}) {
  return (
    <div
      role="status"
      className="flex gap-3 border border-accent-border bg-accent/45 p-5"
      data-testid="status-sequence-created"
    >
      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
        <Check className="size-4" />
      </span>
      <div className="space-y-1">
        <h2 className="font-semibold">{name}</h2>
        <p className="text-sm text-muted-foreground">{note}</p>
        {mode === 'individual' && (
          <p className="pt-1 text-sm font-medium text-foreground">
            No individual enrollment or sending has started.
          </p>
        )}
        <CompletionLink mode={mode} sequenceId={sequenceId} />
      </div>
    </div>
  );
}
