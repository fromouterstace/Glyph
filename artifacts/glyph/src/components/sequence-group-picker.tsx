import { useMemo, useState, type FormEvent } from 'react';
import {
  getListSequenceGroupCandidatesQueryKey,
  useListSequenceGroupCandidates,
  type SequenceGroup,
  type SequenceGroupCandidate,
} from '@workspace/api-client-react';
import {
  CandidateRow,
  CandidatesError,
  CandidatesLoading,
  GroupSaveProblem,
  filterCandidates,
  useGroupSave,
} from '@/components/sequence-group-candidates';

type Props = {
  group?: SequenceGroup;
  onDone: (g: SequenceGroup) => void;
  onCancel: () => void;
};

const EMPTY: SequenceGroupCandidate[] = [];
const btn =
  'rounded-sm border border-border px-3 py-1.5 text-xs font-medium hover:border-foreground/40 disabled:opacity-50';
const field =
  'rounded-sm border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';

function useSelection(initial: string[]) {
  const [ids, setIds] = useState<Set<string>>(() => new Set(initial));
  const toggle = (id: string) =>
    setIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const addAll = (add: string[]) =>
    setIds((prev) => new Set([...prev, ...add]));
  return { ids, toggle, addAll, clear: () => setIds(new Set()) };
}

function submitLabel(pending: boolean, editing: boolean) {
  if (pending) return 'Saving';
  return editing ? 'Save group' : 'Create group';
}

function emptyText(total: number) {
  return total
    ? 'No sequences match this search.'
    : 'No approved individual sequences are available to group.';
}

// Mounted fresh when opened, so name/ids/revision are a snapshot that polling never overwrites.
export function SequenceGroupPicker({ group, onDone, onCancel }: Props) {
  const candidates = useListSequenceGroupCandidates({
    query: {
      queryKey: getListSequenceGroupCandidatesQueryKey(),
      enabled: true,
    },
  });
  const saver = useGroupSave(group, onDone);
  const sel = useSelection(group?.sequenceIds ?? []);
  const [name, setName] = useState(group?.name ?? '');
  const [search, setSearch] = useState('');
  const pending = saver.pending;
  const all = candidates.data?.sequences ?? EMPTY;
  const visible = useMemo(() => filterCandidates(all, search), [all, search]);
  const eligible = (gid: string | null) => !gid || gid === group?.id;
  const ready = !!candidates.data && !candidates.isError;

  function submit(e: FormEvent) {
    e.preventDefault();
    saver.save(name.trim(), [...sel.ids]);
  }

  function list() {
    if (candidates.isLoading) return <CandidatesLoading />;
    if (candidates.isError)
      return (
        <CandidatesError
          error={candidates.error}
          onRetry={() => void candidates.refetch()}
        />
      );
    if (!visible.length)
      return (
        <p
          className="p-3 text-xs text-muted-foreground"
          data-testid="state-candidates-empty"
        >
          {emptyText(all.length)}
        </p>
      );
    return (
      <ul className="divide-y divide-border">
        {visible.map((c) => (
          <CandidateRow
            key={c.id}
            c={c}
            ok={eligible(c.groupId)}
            checked={sel.ids.has(c.id)}
            disabled={pending}
            onToggle={() => sel.toggle(c.id)}
          />
        ))}
      </ul>
    );
  }

  return (
    <form
      onSubmit={submit}
      className="rise space-y-3 border border-border bg-card p-4"
      data-testid="form-sequence-group"
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 text-xs font-medium">
          Group name
          <input
            value={name}
            disabled={pending}
            maxLength={120}
            onChange={(e) => setName(e.target.value)}
            data-testid="input-group-name"
            className={`mt-1 w-full ${field}`}
          />
        </label>
        <p className="pb-2 text-xs text-muted-foreground">
          Personal reporting only. Grouping never changes what or when anything
          sends.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={search}
          aria-label="Search sequences to group"
          disabled={pending}
          placeholder="Search company, name, email, status"
          onChange={(e) => setSearch(e.target.value)}
          data-testid="input-group-search"
          className={`min-w-0 flex-1 ${field}`}
        />
        <button
          type="button"
          onClick={() =>
            sel.addAll(
              visible.filter((c) => eligible(c.groupId)).map((c) => c.id),
            )
          }
          disabled={pending || !visible.length}
          data-testid="button-select-visible"
          className={btn}
        >
          Select visible
        </button>
        <button
          type="button"
          onClick={sel.clear}
          disabled={pending}
          data-testid="button-clear-selection"
          className={btn}
        >
          Clear
        </button>
        <span
          className="font-mono text-[11px] text-muted-foreground"
          data-testid="text-selected-count"
        >
          {sel.ids.size} selected
        </span>
      </div>
      <div className="max-h-80 overflow-y-auto border border-border">
        {list()}
      </div>
      <GroupSaveProblem problem={saver.problem} conflict={saver.conflict} />
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={pending || !ready}
          data-testid="button-save-group"
          className="rounded-sm bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {submitLabel(pending, !!group)}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={pending}
          data-testid="button-cancel-group"
          className="rounded-sm border border-border px-4 py-2 text-sm font-medium"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
