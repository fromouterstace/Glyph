import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'wouter';
import { ArrowLeft } from 'lucide-react';
import {
  getGetSequenceAnalyticsQueryKey,
  getGetSequenceQueryKey,
  getListSequencesQueryKey,
  useGetSequence,
  useUpdateSequence,
  type GetSequence200,
} from '@workspace/api-client-react';
import { ErrorState, SectionHead } from '@/components/bits';
import {
  AutomationNotice,
  SequenceStatusTag,
} from '@/components/sequence-bits';
import { SequenceControls } from '@/components/sequence-controls';
import { SequenceEnrollments } from '@/components/sequence-enrollments';
import { SequenceAnalytics } from '@/components/sequence-analytics';
import { SequenceStepsEditor } from '@/components/sequence-steps-editor';
import { ContactsDirectory } from '@/pages/contacts';
import { SalesforceSequencePicker } from '@/components/salesforce-sequence-picker';
import { SalesforceReportSequencePicker } from '@/components/salesforce-report-enrollment';
import { errorText } from '@/lib/glyph';
import {
  POLL_MS,
  isLive,
  parseSteps,
  toDrafts,
  type StepDraft,
} from '@/lib/sequences';

function pollWhileLive(data: GetSequence200 | undefined) {
  if (!data) return false as const;
  return data.sequence.canEdit === false || data.enrollments.some(isLive)
    ? POLL_MS
    : (false as const);
}

// Keyed by id so drafts, messages and dialogs never leak between sequences.
export default function SequenceDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  return <SequenceDetail key={id} id={id} />;
}

function shouldSyncSequence(
  seq: GetSequence200['sequence'] | undefined,
  previousId: string | null,
) {
  return !!seq && (previousId !== seq.id || seq.canEdit === false);
}

function sequenceLocked(seq: GetSequence200['sequence']) {
  return seq.status === 'archived' || seq.canEdit === false;
}

function SequenceDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useGetSequence(id, {
    query: {
      queryKey: getGetSequenceQueryKey(id),
      enabled: !!id,
      refetchInterval: (query) => pollWhileLive(query.state.data),
    },
  });
  const update = useUpdateSequence();
  const [name, setName] = useState('');
  const [steps, setSteps] = useState<StepDraft[]>([]);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const initFor = useRef<string | null>(null);
  const seq = q.data?.sequence;

  // Initialise once per sequence so background polling never overwrites edits.
  useEffect(() => {
    if (seq && shouldSyncSequence(seq, initFor.current)) {
      initFor.current = seq.id;
      setName(seq.name);
      setSteps(toDrafts(seq.steps));
      setDirty(false);
    }
  }, [seq]);

  if (q.isLoading)
    return (
      <div className="space-y-4" data-testid="state-loading">
        <span className="block h-9 w-64 animate-pulse rounded-sm bg-muted" />
        <span className="block h-40 animate-pulse rounded-sm bg-muted" />
      </div>
    );
  if (q.isError || !q.data || !seq)
    return (
      <ErrorState error={errorText(q.error)} onRetry={() => q.refetch()} />
    );

  const sharedReadOnly = seq.canEdit === false;
  const archived = sequenceLocked(seq);
  function save() {
    if (archived) return;
    if (!name.trim()) return setMsg({ ok: false, text: 'Name the sequence.' });
    const parsed = parseSteps(steps);
    if (!parsed.steps) return setMsg({ ok: false, text: parsed.problem });
    setMsg(null);
    update.mutate(
      { id, data: { name: name.trim(), steps: parsed.steps } },
      {
        onSuccess: (next) => {
          qc.setQueryData(
            getGetSequenceQueryKey(id),
            (old: GetSequence200 | undefined) =>
              old ? { ...old, sequence: next } : old,
          );
          void qc.invalidateQueries({ queryKey: getListSequencesQueryKey() });
          void qc.invalidateQueries({
            queryKey: getGetSequenceAnalyticsQueryKey(id),
          });
          setDirty(false);
          setMsg({
            ok: true,
            text: 'Saved. Changes apply to new enrollments only.',
          });
        },
        onError: (e) => setMsg({ ok: false, text: errorText(e) }),
      },
    );
  }
  const counts = q.data.enrollments.reduce<Record<string, number>>(
    (m, e) => ((m[e.status] = (m[e.status] ?? 0) + 1), m),
    {},
  );

  return (
    <div className="rise space-y-6">
      <Link
        href="/sequences"
        data-testid="link-back-sequences"
        className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" /> Sequences
      </Link>
      <SequenceHeading sequence={seq} />
      <AutomationNotice />
      <SequenceAccess sequence={seq} />
      {seq.status === 'paused' && (
        <p
          className="text-xs text-muted-foreground"
          data-testid="text-paused-hint"
        >
          Paused. Activate to allow enrollment and sending.
        </p>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-xl font-bold">Steps</h2>
          <span className="text-xs text-muted-foreground">
            Each enrollment keeps the steps it started with.
          </span>
        </div>
        <label className="block max-w-md text-xs font-medium">
          Name
          <input
            value={name}
            maxLength={120}
            disabled={archived}
            onChange={(e) => {
              setName(e.target.value);
              setDirty(true);
            }}
            data-testid="input-sequence-name"
            className="mt-1 w-full rounded-sm border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          />
        </label>
        <SequenceStepsEditor
          steps={steps}
          disabled={archived || update.isPending}
          onChange={(s) => {
            setSteps(s);
            setDirty(true);
          }}
        />
        {!archived && (
          <SequenceSaveActions
            pending={update.isPending}
            dirty={dirty}
            message={msg}
            onSave={save}
          />
        )}
      </section>

      {!sharedReadOnly && (
        <SequenceAnalytics sequenceId={seq.id} sequence={seq} />
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 className="font-display text-xl font-bold">Enrollments</h2>
          <span
            className="font-mono text-[11px] text-muted-foreground"
            data-testid="text-enrollment-counts"
          >
            {Object.entries(counts)
              .map(([k, v]) => `${v} ${k.replace('_', ' ')}`)
              .join(' / ') || 'none'}
            {q.isFetching ? ' / refreshing' : ''}
          </span>
        </div>
        <div className="border border-border bg-card">
          <SequenceEnrollments
            sequenceId={seq.id}
            enrollments={q.data.enrollments}
            readOnly={sharedReadOnly}
          />
        </div>
        <p className="text-[11px] text-muted-foreground">
          Showing up to the 200 latest enrollments. Sent steps link to the
          message in Emails.
        </p>
      </section>
    </div>
  );
}

function SequenceHeading({
  sequence,
}: {
  sequence: GetSequence200['sequence'];
}) {
  return (
    <SectionHead
      kicker={`${sequence.steps.length} step${sequence.steps.length === 1 ? '' : 's'}`}
      title={<span data-testid="text-sequence-name">{sequence.name}</span>}
      right={
        <div className="flex items-center gap-4">
          <SequenceStatusTag status={sequence.status} />
          {sequence.canEdit !== false && (
            <SequenceControls key={sequence.id} sequence={sequence} />
          )}
        </div>
      }
    />
  );
}

function SequenceSaveActions({
  pending,
  dirty,
  message,
  onSave,
}: {
  pending: boolean;
  dirty: boolean;
  message: { ok: boolean; text: string } | null;
  onSave: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        onClick={onSave}
        disabled={!dirty || pending}
        data-testid="button-save-steps"
        className="rounded-sm bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
      >
        {pending ? 'Saving' : 'Save changes'}
      </button>
      {dirty && (
        <span className="font-mono text-[10px] uppercase text-primary">
          unsaved
        </span>
      )}
      {message && (
        <p
          role={message.ok ? 'status' : 'alert'}
          data-testid="text-save-result"
          className={
            message.ok
              ? 'text-xs text-[hsl(176_45%_28%)]'
              : 'text-xs text-destructive'
          }
        >
          {message.text}
        </p>
      )}
    </div>
  );
}

export function SequenceAccess({
  sequence,
}: {
  sequence: GetSequence200['sequence'];
}) {
  if (sequence.canEdit === false)
    return (
      <p
        className="text-sm text-muted-foreground"
        data-testid="sequence-shared-readonly"
      >
        Shared sequence · view only. Only its owner can edit, enroll recipients,
        or control sending. Private sent-message links and diagnostics are not
        shared.
      </p>
    );
  if (sequence.status !== 'active')
    return (
      <section
        className="space-y-2 border border-border bg-card p-4 text-sm"
        data-testid="sequence-enrollment-unavailable"
      >
        <h2 className="font-semibold">Add contacts or leads</h2>
        <p role="status">
          {sequence.status === 'paused'
            ? 'Enrollment is unavailable while this sequence is paused. Use Activate at the top of this page to enable enrollment. Activating also resumes existing active enrollments.'
            : 'This sequence is archived and cannot accept new enrollments. Create a new sequence to enroll contacts or leads.'}
        </p>
      </section>
    );
  return (
    <details
      className="border border-border bg-card"
      data-testid="sequence-add-recipients"
    >
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">
        Add contacts or leads
      </summary>
      <div className="p-3">
        <SalesforceSequencePicker sequenceId={sequence.id} />
        <SalesforceReportSequencePicker sequenceId={sequence.id} />
        <ContactsDirectory sequenceId={sequence.id} />
      </div>
    </details>
  );
}
