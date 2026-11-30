import { Link } from 'wouter';
import type {
  SdrOutreachDraft,
  SdrOutreachPreview,
  SdrOutreachStep,
} from '@workspace/api-client-react';
import { EmailHtmlPreview } from '@/components/email-html-preview';
import {
  Alert,
  BTN,
  Confirm,
  INK,
  KICKER,
  PRIMARY,
  StageNumber,
} from '@/components/sdr-outreach-bits';
import type { ReviewCtl } from '@/hooks/use-sdr-review';
import { stamp } from '@/lib/glyph';
import { cumulativeHours, scheduleLabel } from '@/lib/sdr-outreach';

/** Formatted copy goes through the app's allow-list renderer (no images, scripts or styles). */
function PreviewBody({ s, i }: { s: SdrOutreachStep; i: number }) {
  const plain = (
    <p
      className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/85"
      data-testid={`text-preview-body-${i}`}
    >
      {s.body}
    </p>
  );
  if (!s.bodyHtml) return plain;
  return (
    <>
      <div data-testid={`html-preview-body-${i}`}>
        <EmailHtmlPreview html={s.bodyHtml} />
      </div>
      <details className="text-xs">
        <summary
          className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-muted-foreground"
          data-testid={`toggle-preview-plain-${i}`}
        >
          Plain-text version
        </summary>
        {plain}
      </details>
    </>
  );
}

function PreviewView({ p, r }: { p: SdrOutreachPreview; r: ReviewCtl }) {
  const totals = cumulativeHours(p.steps);
  return (
    <div className="space-y-2" data-testid="panel-preview">
      <label className="flex items-center gap-2 text-xs">
        <span className={KICKER}>Preview as</span>
        <select
          data-testid="select-preview-recipient"
          value={p.contactId}
          disabled={r.previewing}
          onChange={(e) => r.runPreview(e.target.value)}
          className="rounded-sm border border-input bg-background px-2 py-1 text-xs"
        >
          {p.recipients.map((x) => (
            <option key={x.contactId} value={x.contactId}>
              {x.name ? `${x.name} <${x.email}>` : x.email}
            </option>
          ))}
        </select>
        <span
          className="font-mono text-[10px] text-muted-foreground"
          data-testid="text-preview-recipient-count"
        >
          {p.recipients.length} recipients
        </span>
      </label>
      <ol className="divide-y divide-border border border-border bg-background">
        {p.steps.map((s, i) => (
          <li
            key={i}
            className="space-y-1 px-3 py-2"
            data-testid={`preview-step-${i}`}
          >
            <div className="font-mono text-[10px] text-muted-foreground">
              {scheduleLabel(i, s.delayHours, totals[i])}
            </div>
            <div
              className="text-sm font-semibold"
              data-testid={`text-preview-subject-${i}`}
            >
              {s.subject}
            </div>
            <PreviewBody s={s} i={i} />
          </li>
        ))}
      </ol>
      {p.notice && (
        <p className="text-[11px] text-muted-foreground">{p.notice}</p>
      )}
    </div>
  );
}

function ApproveStage({
  d,
  r,
  dirty,
}: {
  d: SdrOutreachDraft;
  r: ReviewCtl;
  dirty: boolean;
}) {
  const noRecipients = !d.recipientIds.length;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <StageNumber n={1} done={!!r.preview} />
        <span className="text-sm font-medium">
          Preview revision {d.revision}
        </span>
      </div>
      {dirty && (
        <p
          className="text-xs text-muted-foreground"
          data-testid="text-save-before-preview"
        >
          Save your edits before previewing.
        </p>
      )}
      {noRecipients && (
        <p className="text-xs text-muted-foreground">
          Add at least one recipient to preview.
        </p>
      )}
      <button
        data-testid="button-preview-draft"
        disabled={dirty || noRecipients || r.previewing}
        onClick={() => r.runPreview()}
        className={BTN}
      >
        {r.previewing
          ? 'Resolving'
          : r.preview
            ? 'Refresh preview'
            : 'Preview resolved emails'}
      </button>
      {r.preview && <PreviewView p={r.preview} r={r} />}
      <div className="flex items-center gap-2 pt-2">
        <StageNumber n={2} />
        <span className="text-sm font-medium">Approve this exact revision</span>
      </div>
      <Confirm
        checked={r.approveOk}
        onChange={r.setApproveOk}
        testId="checkbox-approve-confirm"
      >
        I reviewed the resolved copy above. Approval locks revision {d.revision}
        ; it does not enroll or send anything.
      </Confirm>
      <button
        data-testid="button-approve-draft"
        disabled={!r.preview || !r.approveOk || r.approving}
        onClick={r.approve}
        className={PRIMARY}
      >
        {r.approving ? 'Approving' : 'Approve revision'}
      </button>
    </div>
  );
}

function EnrollStage({ d, r }: { d: SdrOutreachDraft; r: ReviewCtl }) {
  return (
    <div className="space-y-2" data-testid="panel-enroll">
      <p className="text-sm" data-testid="text-approved-at">
        Approved {stamp(d.approvedAt)}. Nothing has been sent.
      </p>
      <div className="flex items-center gap-2">
        <StageNumber n={3} />
        <span className="text-sm font-medium">
          Enroll {d.recipientIds.length}{' '}
          {d.recipientIds.length === 1 ? 'recipient' : 'recipients'}
        </span>
      </div>
      <Confirm
        checked={r.enrollOk}
        onChange={r.setEnrollOk}
        testId="checkbox-enroll-confirm"
      >
        I have permission to contact{' '}
        {d.recipientIds.length === 1
          ? 'this approved recipient'
          : `these ${d.recipientIds.length} approved recipients`}
        , and I authorize Glyph to create a sequence and send these three emails
        automatically from my connected mailbox at the target times. Recipients
        who have opted out may still be blocked. Enrolled drafts can no longer
        be edited.
      </Confirm>
      <button
        data-testid="button-enroll-draft"
        disabled={!r.enrollOk || r.enrolling}
        onClick={r.enroll}
        className={INK}
      >
        {r.enrolling ? 'Enrolling' : 'Enroll and schedule'}
      </button>
    </div>
  );
}

function Enrolled({ d, r }: { d: SdrOutreachDraft; r: ReviewCtl }) {
  return (
    <div className="space-y-1 text-sm" data-testid="panel-enrolled">
      <p>This draft is enrolled and locked.</p>
      {r.result && (
        <p
          className="font-mono text-xs text-muted-foreground"
          data-testid="text-enroll-result"
        >
          {r.result.enrolled} enrolled · {r.result.skipped} skipped
        </p>
      )}
      {d.sequenceId && (
        <Link
          href={`/sequences/${encodeURIComponent(d.sequenceId)}`}
          data-testid="link-draft-sequence"
          className="text-xs text-primary underline-offset-2 hover:underline"
        >
          Open sequence
        </Link>
      )}
    </div>
  );
}

export function SdrDraftReview({
  d,
  r,
  dirty,
}: {
  d: SdrOutreachDraft;
  r: ReviewCtl;
  dirty: boolean;
}) {
  let body = null;
  if (d.status === 'draft') body = <ApproveStage d={d} r={r} dirty={dirty} />;
  else if (d.status === 'approved') body = <EnrollStage d={d} r={r} />;
  else if (d.status === 'enrolled') body = <Enrolled d={d} r={r} />;
  if (!body) return null;
  return (
    <div
      className="space-y-3 border-t border-border px-4 py-3"
      data-testid="panel-draft-review"
    >
      {body}
      {r.error && <Alert testId="text-review-error">{r.error}</Alert>}
    </div>
  );
}
