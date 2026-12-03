import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'wouter';
import { Layers, Plus } from 'lucide-react';
import {
  getListSequenceGroupsQueryKey,
  getListSequencesQueryKey,
  useCreateSequence,
  useListSequenceGroups,
  useListSequences,
  type SequenceGroup,
} from '@workspace/api-client-react';
import { EmptyState, ErrorState, SectionHead } from '@/components/bits';
import { AutomationNotice } from '@/components/sequence-bits';
import {
  DirectoryLoading,
  GroupRow,
  GroupsError,
  SequenceRow,
  splitDirectory,
} from '@/components/sequence-directory-rows';
import { SequenceGroupPicker } from '@/components/sequence-group-picker';
import { SequenceStepsEditor } from '@/components/sequence-steps-editor';
import { errorText } from '@/lib/glyph';
import { blankStep, parseSteps, type StepDraft } from '@/lib/sequences';

function CreateSequence({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [, go] = useLocation();
  const create = useCreateSequence();
  const [name, setName] = useState('');
  const [steps, setSteps] = useState<StepDraft[]>([blankStep(true)]);
  const [problem, setProblem] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setProblem('Name the sequence.');
    const parsed = parseSteps(steps);
    if (!parsed.steps) return setProblem(parsed.problem);
    setProblem(null);
    create.mutate(
      { data: { name: name.trim(), steps: parsed.steps } },
      {
        onSuccess: (s) => {
          void qc.invalidateQueries({ queryKey: getListSequencesQueryKey() });
          go(`/sequences/${s.id}`);
        },
        onError: (err) => setProblem(errorText(err)),
      },
    );
  }

  return (
    <form
      onSubmit={submit}
      className="rise space-y-4 border border-border bg-card p-4"
      data-testid="form-create-sequence"
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 text-xs font-medium">
          Sequence name
          <input
            value={name}
            maxLength={120}
            onChange={(e) => setName(e.target.value)}
            data-testid="input-sequence-name"
            className="mt-1 w-full rounded-sm border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <p className="pb-2 text-xs text-muted-foreground">
          New sequences start paused. Nothing sends until you activate and
          enroll.
        </p>
      </div>
      <SequenceStepsEditor
        steps={steps}
        onChange={setSteps}
        disabled={create.isPending}
      />
      {problem && (
        <p
          role="alert"
          className="text-xs text-destructive"
          data-testid="text-create-error"
        >
          {problem}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={create.isPending}
          data-testid="button-save-sequence"
          className="rounded-sm bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {create.isPending ? 'Creating' : 'Create paused sequence'}
        </button>
        <button
          type="button"
          onClick={onClose}
          data-testid="button-cancel-create"
          className="rounded-sm border border-border px-4 py-2 text-sm font-medium"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

function HeaderActions({
  grouping,
  onGroup,
  onCreate,
}: {
  grouping: boolean;
  onGroup: () => void;
  onCreate: () => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {!grouping && (
        <button
          onClick={onGroup}
          data-testid="button-new-group"
          className="inline-flex items-center gap-1.5 rounded-sm border border-border px-3 py-2 text-sm font-medium hover:border-foreground/40"
        >
          <Layers className="size-4" /> Group sequences
        </button>
      )}
      <Link
        href="/sequences/individual"
        data-testid="link-individual-sequences"
        className="inline-flex items-center rounded-sm border border-border px-3 py-2 text-sm font-medium hover:border-foreground/40"
      >
        Individual lead review
      </Link>
      <button
        onClick={onCreate}
        data-testid="button-new-sequence"
        className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
      >
        <Plus className="size-4" /> New sequence
      </button>
    </div>
  );
}

function SequenceDirectory({
  groups,
}: {
  groups: SequenceGroup[] | undefined;
}) {
  const q = useListSequences({
    query: { queryKey: getListSequencesQueryKey() },
  });
  if (q.isLoading) return <DirectoryLoading />;
  if (q.isError || !q.data)
    return (
      <div className="p-5">
        <ErrorState error={errorText(q.error)} onRetry={() => q.refetch()} />
      </div>
    );
  const dir = splitDirectory(q.data.sequences, groups);
  if (!dir.list.length && !dir.groups.length)
    return (
      <EmptyState
        title="No sequences yet"
        body="Write up to 12 steps, activate, then enroll contacts. Replies stop the sequence for that person."
      />
    );
  return (
    <ul className="divide-y divide-border">
      {dir.groups.map((g) => (
        <GroupRow key={g.id} g={g} />
      ))}
      {dir.list.map((s) => (
        <SequenceRow key={s.id} s={s} />
      ))}
    </ul>
  );
}

export default function SequencesPage() {
  const gq = useListSequenceGroups({
    query: {
      queryKey: getListSequenceGroupsQueryKey(),
      refetchInterval: 30000,
    },
  });
  const [creating, setCreating] = useState(false);
  const [grouping, setGrouping] = useState(false);
  const [, go] = useLocation();
  const groups = gq.isSuccess ? gq.data?.groups : undefined;
  return (
    <div className="rise space-y-6">
      <SectionHead
        kicker="Automatic follow-up from Gmail"
        title="Sequences"
        right={
          !creating && (
            <HeaderActions
              grouping={grouping}
              onGroup={() => setGrouping(true)}
              onCreate={() => setCreating(true)}
            />
          )
        }
      />
      <AutomationNotice />
      {creating && <CreateSequence onClose={() => setCreating(false)} />}
      {grouping && (
        <SequenceGroupPicker
          onDone={(g) => go(`/sequences/groups/${g.id}`)}
          onCancel={() => setGrouping(false)}
        />
      )}
      {gq.isError && (
        <GroupsError error={gq.error} onRetry={() => void gq.refetch()} />
      )}
      <div className="border border-border bg-card">
        <SequenceDirectory groups={groups} />
      </div>
    </div>
  );
}
