import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetSequenceGroupQueryKey,
  getListSequenceGroupCandidatesQueryKey,
  getListSequenceGroupsQueryKey,
  useCreateSequenceGroup,
  useUpdateSequenceGroup,
  type SequenceGroup,
  type SequenceGroupCandidate,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';

const MIN = 2;
const MAX = 1000;

export function filterCandidates(
  all: SequenceGroupCandidate[],
  search: string,
) {
  const t = search.trim().toLowerCase();
  if (!t) return all;
  return all.filter((c) =>
    [c.company, c.contactName, c.contactEmail, c.status]
      .join(' ')
      .toLowerCase()
      .includes(t),
  );
}

export function validateGroup(name: string, count: number) {
  if (!name) return 'Name the group.';
  if (count < MIN || count > MAX)
    return `Select between ${MIN} and ${MAX} sequences.`;
  return null;
}

// Owns create/update writes. Revision is snapshotted once when the editor mounts.
export function useGroupSave(
  group: SequenceGroup | undefined,
  onDone: (g: SequenceGroup) => void,
) {
  const qc = useQueryClient();
  const create = useCreateSequenceGroup();
  const update = useUpdateSequenceGroup();
  const [revision] = useState(group?.revision ?? 0);
  const [problem, setProblem] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);

  function finish(g: SequenceGroup) {
    void qc.invalidateQueries({ queryKey: getListSequenceGroupsQueryKey() });
    void qc.invalidateQueries({
      queryKey: getListSequenceGroupCandidatesQueryKey(),
    });
    void qc.invalidateQueries({ queryKey: getGetSequenceGroupQueryKey(g.id) });
    onDone(g);
  }
  function fail(err: unknown) {
    setConflict((err as { status?: number } | null)?.status === 409);
    setProblem(errorText(err));
  }
  function save(name: string, sequenceIds: string[]) {
    const invalid = validateGroup(name, sequenceIds.length);
    setConflict(false);
    setProblem(invalid);
    if (invalid) return;
    const callbacks = { onSuccess: finish, onError: fail };
    if (group)
      update.mutate(
        { id: group.id, data: { revision, name, sequenceIds } },
        callbacks,
      );
    else create.mutate({ data: { name, sequenceIds } }, callbacks);
  }
  return {
    save,
    problem,
    conflict,
    pending: create.isPending || update.isPending,
  };
}

export function CandidateRow({
  c,
  ok,
  checked,
  disabled,
  onToggle,
}: {
  c: SequenceGroupCandidate;
  ok: boolean;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <li>
      <label
        className={`grid grid-cols-[auto_1fr_auto] items-center gap-x-3 px-3 py-2 text-xs md:grid-cols-[auto_1fr_1.2fr_auto] ${ok ? 'cursor-pointer hover:bg-secondary/60' : 'opacity-50'}`}
      >
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled || !ok}
          onChange={onToggle}
          data-testid={`checkbox-candidate-${c.id}`}
        />
        <span className="min-w-0 truncate">
          <span className="font-medium">{c.company || 'No company'}</span>
          <span className="text-muted-foreground">
            {' '}
            · {c.contactName || 'Unnamed'}
          </span>
        </span>
        <span className="hidden truncate font-mono text-[11px] text-muted-foreground md:inline">
          {c.contactEmail}
        </span>
        <span className="font-mono text-[10px] uppercase text-muted-foreground">
          {ok ? `${c.status} · ${c.stepCount} steps` : 'in another group'}
        </span>
      </label>
    </li>
  );
}

export function CandidatesLoading() {
  return (
    <div className="space-y-2 p-3" data-testid="state-candidates-loading">
      {Array.from({ length: 4 }).map((_, i) => (
        <span
          key={i}
          className="block h-3 w-2/3 animate-pulse rounded-sm bg-muted"
        />
      ))}
    </div>
  );
}

export function CandidatesError({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-2 p-3 text-xs text-destructive"
      data-testid="state-candidates-error"
    >
      Could not load sequences to group: {errorText(error)}
      <button
        type="button"
        className="underline"
        onClick={onRetry}
        data-testid="button-candidates-retry"
      >
        Retry
      </button>
    </div>
  );
}

export function GroupSaveProblem({
  problem,
  conflict,
}: {
  problem: string | null;
  conflict: boolean;
}) {
  if (!problem) return null;
  return (
    <p
      role="alert"
      className="text-xs text-destructive"
      data-testid="text-group-error"
    >
      {problem}
      {conflict &&
        ' This group was changed elsewhere. Your edits are kept here; copy them, reload the page to get the latest version, then reapply.'}
    </p>
  );
}
