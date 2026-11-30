import { useState } from 'react';
import { Link } from 'wouter';
import type { SdrOutreachDraft } from '@workspace/api-client-react';
import { ErrorState } from '@/components/bits';
import { SdrDraftEvidence } from '@/components/sdr-draft-evidence';
import { SdrDraftReview } from '@/components/sdr-draft-review';
import { SdrDraftSteps } from '@/components/sdr-draft-steps';
import {
  Alert,
  BTN,
  Confirm,
  DraftStatusTag,
  PRIMARY,
} from '@/components/sdr-outreach-bits';
import {
  SdrRecipientPicker,
  type KnownContacts,
} from '@/components/sdr-recipient-picker';
import { Skeleton } from '@/components/ui/skeleton';
import {
  STALE_NOTICE,
  useSdrDraft,
  type DraftCtl,
} from '@/hooks/use-sdr-draft';
import { useSdrReview } from '@/hooks/use-sdr-review';
import { errorText, stamp } from '@/lib/glyph';

const EDITABLE = new Set<SdrOutreachDraft['status']>(['draft', 'approved']);

function RetryBox({ ctl }: { ctl: DraftCtl }) {
  const [ok, setOk] = useState(false);
  const d = ctl.d;
  if (!d || (d.status !== 'failed' && d.status !== 'insufficient')) return null;
  return (
    <div
      className="space-y-2 border-t border-border px-4 py-3"
      data-testid="panel-draft-retry"
    >
      {d.error && <Alert testId="text-draft-failure">{d.error}</Alert>}
      <Confirm checked={ok} onChange={setOk} testId="checkbox-retry-confirm">
        Research and draft again. This sends public evidence and your offering
        to Claude and uses Apollo, web search and AI credits.
      </Confirm>
      <button
        data-testid="button-retry-draft"
        disabled={!ok || ctl.retrying}
        onClick={ctl.retry}
        className={BTN}
      >
        {ctl.retrying ? 'Queuing' : 'Retry drafting'}
      </button>
    </div>
  );
}

function SaveActions({ ctl }: { ctl: DraftCtl }) {
  if (!ctl.dirty) return null;
  return (
    <div className="flex items-center gap-2">
      <button
        data-testid="button-save-draft"
        disabled={!!ctl.validation || ctl.saving}
        onClick={ctl.save}
        className={PRIMARY}
      >
        {ctl.saving
          ? 'Saving'
          : `Save as revision ${(ctl.d?.revision ?? 0) + 1}`}
      </button>
      <button
        data-testid="button-discard-draft"
        onClick={ctl.discard}
        className={BTN}
      >
        Discard edits
      </button>
      {ctl.d?.status === 'approved' && (
        <span className="text-xs text-muted-foreground">
          Saving withdraws the current approval.
        </span>
      )}
    </div>
  );
}

function SaveBar({ ctl }: { ctl: DraftCtl }) {
  if (!ctl.dirty && !ctl.stale && !ctl.error) return null;
  return (
    <div
      className="sticky bottom-0 z-10 space-y-2 border-t border-border bg-card/95 px-4 py-2.5 backdrop-blur"
      data-testid="bar-draft-save"
    >
      {ctl.stale && <Alert testId="text-draft-stale">{STALE_NOTICE}</Alert>}
      {ctl.validation && ctl.dirty && (
        <Alert testId="text-draft-validation">{ctl.validation}</Alert>
      )}
      {ctl.error && <Alert testId="text-draft-error">{ctl.error}</Alert>}
      <SaveActions ctl={ctl} />
    </div>
  );
}

function Loaded({
  id,
  ctl,
  d,
}: {
  id: string;
  ctl: DraftCtl;
  d: SdrOutreachDraft;
}) {
  const review = useSdrReview(id, ctl);
  const known: KnownContacts = new Map(
    (review.preview?.recipients ?? []).map((p) => [
      p.contactId,
      { name: p.name, email: p.email },
    ]),
  );
  const cur = ctl.current ?? { steps: d.steps, recipientIds: d.recipientIds };
  const locked = !EDITABLE.has(d.status);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
        <Link
          href={`/companies/${encodeURIComponent(d.domain)}`}
          data-testid="link-draft-company"
          className="font-display text-lg font-bold hover:text-primary"
        >
          {d.domain}
        </Link>
        <DraftStatusTag status={d.status} testId="status-draft-detail" />
        <span
          className="ml-auto font-mono text-[10px] text-muted-foreground"
          data-testid="text-draft-revision"
        >
          rev {d.revision} · updated {stamp(d.updatedAt)}
        </span>
      </div>
      {(d.status === 'queued' || d.status === 'running') && (
        <p
          className="px-4 py-6 text-sm text-muted-foreground"
          data-testid="text-draft-pending"
        >
          Claude is researching {d.domain} and drafting three emails. This page
          updates on its own.
        </p>
      )}
      <RetryBox ctl={ctl} />
      {cur.steps.length > 0 && (
        <SdrDraftSteps
          steps={cur.steps}
          locked={locked}
          onChange={(steps) => ctl.edit({ ...cur, steps })}
        />
      )}
      {(EDITABLE.has(d.status) || d.status === 'enrolled') && (
        <SdrRecipientPicker
          ids={cur.recipientIds}
          locked={locked}
          domain={d.domain}
          known={known}
          onChange={(recipientIds) => ctl.edit({ ...cur, recipientIds })}
        />
      )}
      <SaveBar ctl={ctl} />
      <SdrDraftReview d={d} r={review} dirty={ctl.dirty} />
      <SdrDraftEvidence d={d} />
    </>
  );
}

export function SdrDraftDetail({ id }: { id: string }) {
  const ctl = useSdrDraft(id);
  let body;
  if (ctl.q.isLoading)
    body = (
      <div className="space-y-2 p-4" data-testid="draft-loading">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-40" />
      </div>
    );
  else if (ctl.q.isError || !ctl.d)
    body = (
      <ErrorState
        error={errorText(ctl.q.error)}
        onRetry={() => ctl.q.refetch()}
      />
    );
  else body = <Loaded id={id} ctl={ctl} d={ctl.d} />;
  return (
    <section
      className="rise border border-border bg-card"
      data-testid="panel-draft-detail"
    >
      {body}
    </section>
  );
}
