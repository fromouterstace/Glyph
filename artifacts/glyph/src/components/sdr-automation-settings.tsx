import { Skeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/bits';
import {
  Alert,
  BTN,
  Confirm,
  FIELD,
  KICKER,
  PRIMARY,
} from '@/components/sdr-outreach-bits';
import type { AutomationCtl } from '@/hooks/use-sdr-automation';
import { errorText, stamp } from '@/lib/glyph';
import { OFFERING_MAX, OFFERING_MIN } from '@/lib/sdr-outreach';
import type { SdrAutomation } from '@workspace/api-client-react';

function Summary({ a }: { a: SdrAutomation }) {
  return (
    <dl className="grid grid-cols-3 gap-px border-y border-border bg-border font-mono text-[11px]">
      <div className="bg-card px-3 py-2">
        <dt className={KICKER}>State</dt>
        <dd data-testid="text-automation-state" className="mt-0.5 text-sm">
          {a.enabled ? 'On' : 'Paused'}
        </dd>
      </div>
      <div className="bg-card px-3 py-2">
        <dt className={KICKER}>Pending</dt>
        <dd data-testid="text-automation-pending" className="mt-0.5 text-sm">
          {a.pending}
        </dd>
      </div>
      <div className="bg-card px-3 py-2">
        <dt className={KICKER}>Daily limit</dt>
        <dd data-testid="text-automation-limit" className="mt-0.5 text-sm">
          {a.dailyLimit} checks
        </dd>
      </div>
    </dl>
  );
}

function Disclosure() {
  return (
    <p className="text-xs leading-relaxed text-muted-foreground">
      When on, each new company that appears in your mail after this point is
      researched once. Public evidence and your offering text are sent to
      Claude, with Apollo and native web search. This spends AI, Apollo and web
      search credits. Existing companies are not backfilled. Results are private
      drafts: nothing is sent or enrolled until you preview, approve and then
      enroll each one yourself.
    </p>
  );
}

function Editor({ ctl }: { ctl: AutomationCtl }) {
  const f = ctl.form;
  if (!f) return null;
  const n = f.offering.trim().length;
  return (
    <div className="space-y-3 px-4 py-3" data-testid="form-automation">
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          data-testid="toggle-automation-enabled"
          checked={f.enabled}
          onChange={(e) =>
            ctl.setForm({ ...f, enabled: e.target.checked, confirmed: false })
          }
          className="accent-[hsl(var(--primary))]"
        />
        Draft outreach for new companies
      </label>
      <label className="block space-y-1">
        <span className={KICKER}>What you offer</span>
        <textarea
          data-testid="input-automation-offering"
          value={f.offering}
          maxLength={OFFERING_MAX}
          rows={5}
          onChange={(e) =>
            ctl.setForm({ ...f, offering: e.target.value, confirmed: false })
          }
          placeholder="Who you help, the problem you solve, and proof you can share."
          className={FIELD}
        />
        <span
          className="block text-right font-mono text-[10px] text-muted-foreground"
          data-testid="text-offering-count"
        >
          {n} / {OFFERING_MAX} (min {OFFERING_MIN} when on)
        </span>
      </label>
      {ctl.validation && (
        <Alert testId="text-automation-validation">{ctl.validation}</Alert>
      )}
      {ctl.needsConfirm && (
        <Confirm
          checked={f.confirmed}
          onChange={(v) => ctl.setForm({ ...f, confirmed: v })}
          testId="checkbox-automation-confirm"
        >
          I understand public company evidence and my offering are sent to
          Claude, that Apollo, native web search and AI credits are used for
          each new company, and that history is not backfilled.
        </Confirm>
      )}
      {!f.enabled && (
        <p
          className="text-xs text-muted-foreground"
          data-testid="text-pause-scope"
        >
          Pausing stops future queued research and drafting. Mail already sent
          and drafts you explicitly enrolled continue unchanged.
        </p>
      )}
      {ctl.error && <Alert testId="text-automation-error">{ctl.error}</Alert>}
      <div className="flex gap-2">
        <button
          data-testid="button-save-automation"
          disabled={!ctl.canSave}
          onClick={ctl.save}
          className={PRIMARY}
        >
          {ctl.saving
            ? 'Saving'
            : f.enabled
              ? 'Turn on and save'
              : 'Save paused'}
        </button>
        <button
          data-testid="button-cancel-automation"
          onClick={ctl.cancel}
          className={BTN}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function Body({ ctl }: { ctl: AutomationCtl }) {
  const { q } = ctl;
  if (q.isLoading)
    return (
      <div className="space-y-2 p-4" data-testid="automation-loading">
        <Skeleton className="h-10" />
        <Skeleton className="h-4 w-48" />
      </div>
    );
  if (q.isError || !q.data)
    return (
      <ErrorState error={errorText(q.error)} onRetry={() => q.refetch()} />
    );
  const a = q.data;
  return (
    <>
      <Summary a={a} />
      {ctl.form ? (
        <Editor ctl={ctl} />
      ) : (
        <div className="space-y-2 px-4 py-3 text-sm">
          <p
            className="whitespace-pre-wrap text-foreground/85"
            data-testid="text-automation-offering"
          >
            {a.offering || 'No offering described yet.'}
          </p>
          {a.baselineAt && (
            <p
              className="font-mono text-[11px] text-muted-foreground"
              data-testid="text-automation-baseline"
            >
              Applies to companies first seen after {stamp(a.baselineAt)}
            </p>
          )}
        </div>
      )}
      {a.notice && (
        <p
          className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground"
          data-testid="text-automation-notice"
        >
          {a.notice}
        </p>
      )}
    </>
  );
}

export function SdrAutomationSettings({ ctl }: { ctl: AutomationCtl }) {
  return (
    <section
      className="border border-border bg-card"
      data-testid="panel-sdr-automation"
    >
      <h2 className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <span className="font-display text-lg font-bold">
          New-company drafting
        </span>
        {!ctl.form && ctl.q.data && (
          <button
            data-testid="button-edit-automation"
            onClick={ctl.startEdit}
            className={BTN}
          >
            {ctl.q.data.enabled ? 'Edit or pause' : 'Set up'}
          </button>
        )}
      </h2>
      <div className="px-4 pt-3">
        <Disclosure />
      </div>
      <div className="pt-3">
        <Body ctl={ctl} />
      </div>
    </section>
  );
}
