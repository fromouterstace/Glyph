import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'wouter';
import { ArrowUpRight, Check, Clock, Globe, Lock } from 'lucide-react';
import {
  getGetIndividualSequenceQueryKey,
  getListIndividualSequencesQueryKey,
  getListSequenceGroupsQueryKey,
  getListSequencesQueryKey,
  useApproveIndividualSequence,
  useEditIndividualSequence,
  type GetIndividualSequence200,
  type IndividualDraft,
  type IndividualDraftStep,
} from '@workspace/api-client-react';
import { Caveat } from '@/components/bits';
import { isPreview } from '@/components/salesforce-report-enrollment-state';
import { errorText, stamp } from '@/lib/glyph';
import {
  clock,
  fullName,
  safeHttps,
  sameSteps,
  stepProblem,
  zoneLabel,
} from '@/lib/individual-sequences';

const field =
  'mt-1 w-full rounded-sm border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';

function Research({ draft }: { draft: IndividualDraft }) {
  return (
    <section
      className="border border-border bg-card p-4"
      data-testid="section-research"
    >
      <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
        Research Claude retained
      </div>
      <p
        className="mt-2 whitespace-pre-wrap text-sm leading-relaxed"
        data-testid="text-research-summary"
      >
        {draft.researchSummary || 'No research summary was submitted.'}
      </p>
      {draft.researchSources.length > 0 && (
        <ul className="mt-3 space-y-1">
          {draft.researchSources.map((src, i) => {
            const href = safeHttps(src);
            return (
              <li key={i} className="truncate font-mono text-[11px]">
                {href ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    referrerPolicy="no-referrer"
                    data-testid={`link-source-${i}`}
                    className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"
                  >
                    {href} <ArrowUpRight className="size-3" />
                  </a>
                ) : (
                  <span
                    className="text-muted-foreground"
                    data-testid={`text-source-${i}`}
                  >
                    {src} (not linked: only HTTPS sources open)
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function IndividualReview({ data }: { data: GetIndividualSequence200 }) {
  const { draft, batchStatus } = data;
  const qc = useQueryClient();
  const edit = useEditIndividualSequence();
  const approve = useApproveIndividualSequence();
  const preview = isPreview();

  const [steps, setSteps] = useState<IndividualDraftStep[]>(draft.steps);
  const [saved, setSaved] = useState<{
    revision: number;
    steps: IndividualDraftStep[];
  }>({
    revision: draft.revision,
    steps: draft.steps,
  });
  const [consent, setConsent] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const forId = useRef(draft.id);
  const locallyDirty = !sameSteps(steps, saved.steps);
  const showingLatest = draft.revision > saved.revision && !locallyDirty;
  const visibleSteps = showingLatest ? draft.steps : steps;
  const visibleRevision = showingLatest ? draft.revision : saved.revision;
  const visibleSavedSteps = showingLatest ? draft.steps : saved.steps;
  const dirty = !sameSteps(visibleSteps, visibleSavedSteps);
  const stale = draft.revision > visibleRevision;

  // Reset only when the draft identity changes; background refetches never clobber edits.
  useEffect(() => {
    if (forId.current !== draft.id) {
      forId.current = draft.id;
      setSteps(draft.steps);
      setSaved({ revision: draft.revision, steps: draft.steps });
      setConsent(false);
      setProblem(null);
      setNote(null);
    }
  }, [draft]);

  const approved = draft.status === 'approved';
  const busy = edit.isPending || approve.isPending;
  const visibleNote = showingLatest
    ? 'A newer saved revision is now shown.'
    : note;
  const visibleConsent = showingLatest ? false : consent;

  function updateConsent(value: boolean) {
    if (showingLatest) {
      setSaved({ revision: draft.revision, steps: draft.steps });
      setSteps(draft.steps);
    }
    setConsent(value);
  }

  function change(i: number, patch: Partial<IndividualDraftStep>) {
    if (showingLatest)
      setSaved({ revision: draft.revision, steps: draft.steps });
    setSteps((s) =>
      (showingLatest ? draft.steps : s).map((st, j) =>
        j === i ? { ...st, ...patch } : st,
      ),
    );
    setConsent(false);
    setNote(null);
  }

  function refreshList() {
    void qc.invalidateQueries({ queryKey: getListSequenceGroupsQueryKey() });
    void qc.invalidateQueries({ queryKey: getListSequencesQueryKey() });
    void qc.invalidateQueries({
      queryKey: getListIndividualSequencesQueryKey(),
    });
  }

  async function save() {
    const p = stepProblem(visibleSteps);
    if (p) return setProblem(p);
    setProblem(null);
    try {
      const next = await edit.mutateAsync({
        id: draft.id,
        data: { revision: visibleRevision, steps: visibleSteps },
      });
      setSaved({ revision: next.revision, steps: next.steps });
      setSteps(next.steps);
      setConsent(false);
      setNote(`Saved revision ${next.revision}.`);
      qc.setQueryData(
        getGetIndividualSequenceQueryKey(draft.id),
        (old: GetIndividualSequence200 | undefined) =>
          old ? { ...old, draft: next } : old,
      );
      refreshList();
    } catch (err) {
      setProblem(errorText(err));
    }
  }

  async function approveSaved() {
    if (blocker) return;
    setProblem(null);
    try {
      const res = await approve.mutateAsync({
        id: draft.id,
        data: { revision: visibleRevision, permissionConfirmed: true },
      });
      qc.setQueryData(
        getGetIndividualSequenceQueryKey(draft.id),
        (old: GetIndividualSequence200 | undefined) =>
          old ? { ...old, draft: res.draft } : old,
      );
      setNote(
        res.alreadyApproved
          ? 'This draft was already approved.'
          : 'Approved and scheduled.',
      );
      refreshList();
    } catch (err) {
      setProblem(errorText(err));
    }
  }

  const blocker = approvalBlocker({
    approved,
    preview,
    batchComplete: batchStatus === 'complete',
    dirty,
    consent: visibleConsent,
    stale,
  });
  const locked = approved || busy;

  return (
    <div className="rise space-y-4" data-testid={`review-${draft.id}`}>
      <ReviewHeader
        draft={draft}
        batchStatus={batchStatus}
        revision={visibleRevision}
      />
      <Research draft={draft} />
      <Caveat>
        Times are the lead's local time. Steps default to 7:31 a.m. every day;
        follow-ups keep step 1's subject in the same thread. Autoscale sleep and
        pacing of 1 send per minute (100-day window) mean exact send times are
        not guaranteed.
      </Caveat>
      {stale && dirty && (
        <p
          className="border border-primary/40 bg-primary/5 px-3 py-2 text-xs"
          data-testid="text-stale"
        >
          A newer revision ({draft.revision}) exists on the server. Your edits
          are kept; saving will be rejected if revisions conflict.
        </p>
      )}
      <ol className="space-y-3">
        {visibleSteps.map((s, i) => (
          <StepCard
            key={i}
            index={i}
            step={s}
            disabled={locked}
            onChange={(patch) => change(i, patch)}
          />
        ))}
      </ol>
      <Messages problem={problem} note={visibleNote} />
      {approved ? (
        <ApprovedNotice draft={draft} />
      ) : (
        <ApprovalBar
          name={fullName(draft)}
          revision={visibleRevision}
          consent={visibleConsent}
          setConsent={updateConsent}
          dirty={dirty}
          busy={busy}
          saving={edit.isPending}
          approving={approve.isPending}
          blocker={blocker}
          onSave={() => void save()}
          onApprove={() => void approveSaved()}
        />
      )}
    </div>
  );
}

function approvalBlocker(v: {
  approved: boolean;
  preview: boolean;
  batchComplete: boolean;
  dirty: boolean;
  consent: boolean;
  stale: boolean;
}): string | null {
  if (v.approved) return null;
  if (v.preview)
    return 'Approval is disabled in Preview. Open published Glyph to approve; you can still edit and save here.';
  if (!v.batchComplete)
    return 'Claude is still submitting this batch. Approval unlocks once the batch is complete.';
  if (v.stale)
    return 'A newer revision was saved. Reload the latest draft before approving.';
  if (v.dirty)
    return 'Save your edits first. Approval applies only to the exact saved revision.';
  if (!v.consent) return 'Confirm permission to email this lead.';
  return null;
}

function ReviewHeader({
  draft,
  batchStatus,
  revision,
}: {
  draft: IndividualDraft;
  batchStatus: string;
  revision: number;
}) {
  const fallback = draft.timeZoneSource === 'fallback';
  return (
    <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
      <div className="min-w-0">
        <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-primary">
          {draft.batchName} · {draft.company || 'No company'} / Lead{' '}
          {draft.leadId}
        </div>
        <h2
          className="font-display mt-1 text-2xl font-extrabold"
          data-testid="text-lead-name"
        >
          {fullName(draft)}
        </h2>
        <div
          className="font-mono text-xs text-muted-foreground"
          data-testid="text-lead-email"
        >
          {draft.email}
        </div>
      </div>
      <div className="space-y-1 text-right text-xs">
        <div
          className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-1 font-mono text-[11px] ${
            fallback
              ? 'bg-[hsl(40_70%_52%/0.16)] text-[hsl(32_70%_30%)]'
              : 'bg-accent text-accent-foreground'
          }`}
          data-testid="text-timezone"
        >
          <Globe className="size-3" /> {zoneLabel(draft)}
        </div>
        {fallback && (
          <div className="text-muted-foreground">
            Salesforce had no time zone for this lead.
          </div>
        )}
        <div className="font-mono text-[11px] text-muted-foreground">
          rev {revision} / batch {batchStatus} / {stamp(draft.createdAt)}
        </div>
      </div>
    </header>
  );
}

function StepCard({
  index: i,
  step: s,
  disabled,
  onChange,
}: {
  index: number;
  step: IndividualDraftStep;
  disabled: boolean;
  onChange: (patch: Partial<IndividualDraftStep>) => void;
}) {
  return (
    <li className="border border-border bg-card" data-testid={`step-${i}`}>
      <div className="flex flex-wrap items-center gap-3 border-b border-border bg-secondary/50 px-3 py-2">
        <span className="font-mono text-[11px] font-medium">STEP {i + 1}</span>
        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
          <Clock className="size-3" /> {s.sendDate} {clock(s.sendTime)}
        </span>
        {i > 0 && (
          <span className="text-[11px] text-muted-foreground">
            Follow-up in thread
          </span>
        )}
      </div>
      <div className="grid gap-3 p-3 md:grid-cols-[1fr_9rem_7rem]">
        <label className="text-xs font-medium">
          Subject
          <input
            value={s.subject}
            maxLength={998}
            disabled={disabled}
            onChange={(e) => onChange({ subject: e.target.value })}
            data-testid={`input-subject-${i}`}
            className={field}
          />
        </label>
        <label className="text-xs font-medium">
          Local date
          <input
            type="date"
            value={s.sendDate}
            disabled={disabled}
            onChange={(e) => onChange({ sendDate: e.target.value })}
            data-testid={`input-date-${i}`}
            className={field}
          />
        </label>
        <label className="text-xs font-medium">
          Local time
          <input
            type="time"
            value={s.sendTime}
            disabled={disabled}
            onChange={(e) => onChange({ sendTime: e.target.value })}
            data-testid={`input-time-${i}`}
            className={field}
          />
        </label>
        <label className="text-xs font-medium md:col-span-3">
          Body
          <textarea
            value={s.body}
            rows={7}
            maxLength={20000}
            disabled={disabled}
            onChange={(e) => onChange({ body: e.target.value })}
            data-testid={`input-body-${i}`}
            className={`${field} font-sans leading-relaxed`}
          />
        </label>
      </div>
    </li>
  );
}

function Messages({
  problem,
  note,
}: {
  problem: string | null;
  note: string | null;
}) {
  return (
    <>
      {problem && (
        <p
          role="alert"
          className="text-xs text-destructive"
          data-testid="text-review-error"
        >
          {problem}
        </p>
      )}
      {note && (
        <p
          role="status"
          className="text-xs text-[hsl(176_45%_28%)]"
          data-testid="text-review-note"
        >
          {note}
        </p>
      )}
    </>
  );
}

function ApprovedNotice({ draft }: { draft: IndividualDraft }) {
  return (
    <div
      className="flex flex-wrap items-center gap-3 border border-[hsl(176_45%_32%/0.4)] bg-accent/50 p-4 text-sm"
      data-testid="state-approved"
    >
      <Lock className="size-4" />
      <span>Approved {stamp(draft.approvedAt)}. This copy is read-only.</span>
      {draft.sequenceId && (
        <Link
          href={`/sequences/${draft.sequenceId}`}
          data-testid="link-approved-sequence"
          className="ml-auto inline-flex items-center gap-1 font-semibold text-primary hover:underline"
        >
          Open sequence <ArrowUpRight className="size-3.5" />
        </Link>
      )}
    </div>
  );
}

function ApprovalBar(p: {
  name: string;
  revision: number;
  consent: boolean;
  setConsent: (v: boolean) => void;
  dirty: boolean;
  busy: boolean;
  saving: boolean;
  approving: boolean;
  blocker: string | null;
  onSave: () => void;
  onApprove: () => void;
}) {
  return (
    <div className="sticky bottom-0 space-y-3 border border-border bg-card/95 p-4 backdrop-blur">
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          checked={p.consent}
          disabled={p.dirty || p.busy}
          onChange={(e) => p.setConsent(e.target.checked)}
          data-testid="checkbox-permission"
          className="mt-1 accent-[hsl(var(--primary))]"
        />
        <span>
          I have permission to email {p.name} and approve saved revision{' '}
          {p.revision} exactly as shown.
        </span>
      </label>
      {p.blocker && (
        <p
          className="text-xs text-muted-foreground"
          data-testid="text-approval-blocker"
        >
          {p.blocker}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={p.onSave}
          disabled={!p.dirty || p.busy}
          data-testid="button-save-draft"
          className="rounded-sm border border-border px-4 py-2 text-sm font-medium hover:border-foreground/40 disabled:opacity-50"
        >
          {saveLabel(p.saving, p.dirty)}
        </button>
        <button
          type="button"
          onClick={p.onApprove}
          disabled={!!p.blocker || p.busy}
          data-testid="button-approve-draft"
          className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          <Check className="size-4" />{' '}
          {p.approving ? 'Approving' : `Approve revision ${p.revision}`}
        </button>
      </div>
    </div>
  );
}

function saveLabel(saving: boolean, dirty: boolean) {
  if (saving) return 'Saving';
  return dirty ? 'Save edits' : 'Saved';
}
