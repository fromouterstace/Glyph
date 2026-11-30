import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'wouter';
import { Plus } from 'lucide-react';
import {
  getListSequencesQueryKey,
  useCreateSequence,
  useListSequences,
} from '@workspace/api-client-react';
import { EmptyState, ErrorState, SectionHead } from '@/components/bits';
import {
  AutomationNotice,
  SequenceStatusTag,
} from '@/components/sequence-bits';
import { SequenceStepsEditor } from '@/components/sequence-steps-editor';
import { errorText, stamp } from '@/lib/glyph';
import {
  blankStep,
  delayLabel,
  parseSteps,
  type StepDraft,
} from '@/lib/sequences';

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

export default function SequencesPage() {
  const q = useListSequences({
    query: { queryKey: getListSequencesQueryKey() },
  });
  const [creating, setCreating] = useState(false);
  const list = q.data?.sequences ?? [];
  return (
    <div className="rise space-y-6">
      <SectionHead
        kicker="Automatic follow-up from Gmail"
        title="Sequences"
        right={
          !creating && (
            <div className="flex flex-wrap gap-2">
              <Link
                href="/sequences/individual"
                data-testid="link-individual-sequences"
                className="inline-flex items-center rounded-sm border border-border px-3 py-2 text-sm font-medium hover:border-foreground/40"
              >
                Individual lead review
              </Link>
              <button
                onClick={() => setCreating(true)}
                data-testid="button-new-sequence"
                className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
              >
                <Plus className="size-4" /> New sequence
              </button>
            </div>
          )
        }
      />
      <AutomationNotice />
      {creating && <CreateSequence onClose={() => setCreating(false)} />}
      <div className="border border-border bg-card">
        {q.isLoading ? (
          <ul className="divide-y divide-border" data-testid="state-loading">
            {Array.from({ length: 5 }).map((_, i) => (
              <li key={i} className="flex gap-3 px-4 py-3.5">
                <span className="h-3 w-48 animate-pulse rounded-sm bg-muted" />
                <span className="ml-auto h-3 w-20 animate-pulse rounded-sm bg-muted" />
              </li>
            ))}
          </ul>
        ) : q.isError || !q.data ? (
          <div className="p-5">
            <ErrorState
              error={errorText(q.error)}
              onRetry={() => q.refetch()}
            />
          </div>
        ) : !list.length ? (
          <EmptyState
            title="No sequences yet"
            body="Write up to 12 steps, activate, then enroll contacts. Replies stop the sequence for that person."
          />
        ) : (
          <ul className="divide-y divide-border">
            {list.map((s) => (
              <li key={s.id}>
                <Link
                  href={`/sequences/${s.id}`}
                  data-testid={`link-sequence-${s.id}`}
                  className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 outline-none hover:bg-secondary/60 focus-visible:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:grid-cols-[1.5fr_1.5fr_0.7fr_0.8fr]"
                >
                  <span className="truncate text-sm font-medium">{s.name}</span>
                  <span className="order-last col-span-2 flex flex-wrap items-center gap-1 font-mono text-[10px] text-muted-foreground md:order-none md:col-span-1">
                    {s.steps.map((st, i) => (
                      <span
                        key={i}
                        className="rounded-[2px] bg-muted px-1 py-0.5"
                      >
                        {i === 0 ? '' : '+'}
                        {delayLabel(st.delayHours)}
                      </span>
                    ))}
                  </span>
                  <SequenceStatusTag status={s.status} />
                  <span className="hidden text-right font-mono text-[11px] text-muted-foreground md:inline">
                    {stamp(s.createdAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
