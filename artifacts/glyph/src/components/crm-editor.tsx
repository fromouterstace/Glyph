import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'wouter';
import { RotateCcw, X } from 'lucide-react';
import {
  useUpdateCrmRecord,
  type CrmRecord,
  type CrmStage,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';
import { useToast } from '@/hooks/use-toast';
import {
  CRM_PREFIX,
  STAGES,
  STAGE_INFO,
  domainOf,
  draftError,
  draftOf,
  sameDraft,
  toInput,
  type Draft,
  type Outcome,
} from '@/lib/crm';

export function CrmEditor({
  record,
  onClose,
}: {
  record: CrmRecord;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const save = useUpdateCrmRecord();
  const { toast } = useToast();
  // Initialised once per mounted contact (parent keys by contactId) so background polling never clobbers edits.
  const [draft, setDraft] = useState<Draft>(() => draftOf(record));
  const invalid = draftError(draft);
  const dirty = !sameDraft(draft, draftOf(record));
  const domain = domainOf(record.email);

  function submit(next: Draft) {
    if (draftError(next)) return;
    save.mutate(
      { contactId: record.contactId, data: toInput(next) },
      {
        onSuccess: () => {
          void qc.invalidateQueries({ queryKey: [CRM_PREFIX] });
          toast({
            title: 'CRM record saved',
            description: next.stage ?? 'Automatic classification restored.',
          });
          onClose();
        },
      },
    );
  }

  if (record.canEdit === false)
    return <SharedCrmRecord record={record} onClose={onClose} />;
  return (
    <section
      aria-label={`Edit ${record.name || record.email}`}
      data-testid="panel-crm-editor"
      className="flex flex-col gap-4 border border-border bg-card p-4"
    >
      <CrmEditorHeader record={record} domain={domain} onClose={onClose} />

      <div className="grid grid-cols-2 gap-2 font-mono text-[11px] text-muted-foreground">
        <span>Automatic</span>
        <span data-testid="text-crm-auto" className="text-foreground">
          {record.automaticStage ?? 'Unclassified'}
        </span>
        <span>Mode</span>
        <span data-testid="text-crm-mode" className="text-foreground">
          {record.manual ? 'Manual' : 'Automatic'}
        </span>
      </div>

      <CrmStageInput draft={draft} setDraft={setDraft} record={record} />

      {draft.stage === 'Closed Opportunity' && (
        <fieldset className="flex gap-3 text-sm">
          <legend className="mb-1 text-xs font-medium">Outcome</legend>
          {(['Lost', 'Won'] as Outcome[]).map((o) => (
            <label key={o} className="flex items-center gap-1.5">
              <input
                type="radio"
                name="crm-outcome"
                value={o}
                checked={draft.outcome === o}
                onChange={() => setDraft({ ...draft, outcome: o })}
                data-testid={`radio-crm-outcome-${o.toLowerCase()}`}
                className="accent-[hsl(var(--primary))]"
              />
              {o}
            </label>
          ))}
        </fieldset>
      )}

      <label className="flex flex-col gap-1 text-xs font-medium">
        Notes
        <textarea
          data-testid="input-crm-notes"
          value={draft.notes}
          maxLength={10000}
          rows={6}
          onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
          className="rounded-sm border border-input bg-background px-2 py-1.5 text-sm font-normal"
        />
        <span className="self-end font-mono text-[10px] font-normal text-muted-foreground">
          {draft.notes.length}/10000
        </span>
      </label>

      {invalid && (
        <p
          role="alert"
          className="text-xs text-destructive"
          data-testid="text-crm-invalid"
        >
          {invalid}
        </p>
      )}
      {save.isError && (
        <p
          role="alert"
          className="text-xs text-destructive"
          data-testid="text-crm-save-error"
        >
          Not saved: {errorText(save.error)} Your edits are kept.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="button-crm-save"
          disabled={!!invalid || save.isPending || !dirty}
          onClick={() => submit(draft)}
          className="rounded-sm bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
        >
          {save.isPending ? 'Saving…' : 'Save'}
        </button>
        {record.manual && (
          <button
            type="button"
            data-testid="button-crm-auto"
            disabled={save.isPending}
            onClick={() => {
              const next = { ...draft, stage: null, outcome: null };
              setDraft(next);
              submit(next);
            }}
            className="inline-flex items-center gap-1.5 rounded-sm border border-border px-3 py-1.5 text-xs font-medium disabled:opacity-50"
          >
            <RotateCcw className="size-3.5" /> Return to automatic
          </button>
        )}
      </div>
    </section>
  );
}

function CrmEditorHeader({
  record,
  domain,
  onClose,
}: {
  record: CrmRecord;
  domain: string;
  onClose: () => void;
}) {
  return (
    <header className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <h2 className="font-display truncate text-lg font-bold">
          {record.name || record.email}
        </h2>
        <div className="flex flex-wrap gap-x-3 font-mono text-[11px]">
          <Link
            href={`/contacts/${record.contactId}`}
            data-testid="link-crm-contact"
            className="text-primary underline-offset-4 hover:underline"
          >
            Contact
          </Link>
          {domain && (
            <Link
              href={`/companies/${encodeURIComponent(domain)}`}
              data-testid="link-crm-company"
              className="text-primary underline-offset-4 hover:underline"
            >
              {record.company || domain}
            </Link>
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close editor"
        data-testid="button-crm-close"
        className="rounded-sm p-1 text-muted-foreground hover:bg-secondary"
      >
        <X className="size-4" />
      </button>
    </header>
  );
}

function CrmStageInput({
  draft,
  setDraft,
  record,
}: {
  draft: Draft;
  setDraft: (draft: Draft) => void;
  record: CrmRecord;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium">
      Stage
      <select
        data-testid="select-crm-stage"
        value={draft.stage ?? ''}
        onChange={(e) =>
          setDraft({
            ...draft,
            stage: (e.target.value || null) as CrmStage | null,
          })
        }
        className="rounded-sm border border-input bg-background px-2 py-1.5 text-sm"
      >
        <option value="">
          Automatic ({record.automaticStage ?? 'Unclassified'})
        </option>
        {STAGES.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
      {draft.stage && (
        <span className="font-normal text-muted-foreground">
          {STAGE_INFO[draft.stage].text}
        </span>
      )}
    </label>
  );
}

function SharedCrmRecord({
  record,
  onClose,
}: {
  record: CrmRecord;
  onClose: () => void;
}) {
  return (
    <section
      className="space-y-3 border border-border bg-card p-4"
      data-testid="panel-crm-readonly"
    >
      <h2 className="font-display text-lg font-bold">
        {record.name || record.email}
      </h2>
      <p className="text-xs text-muted-foreground">
        Shared record · view only. Only its owner can change its stage or enroll
        it.
      </p>
      <Link
        href={`/contacts/${record.contactId}`}
        className="text-sm text-primary underline"
      >
        View contact
      </Link>
      <p className="text-sm">
        {record.stage ?? 'Unclassified'} {record.closedOutcome ?? ''}
      </p>
      <p className="whitespace-pre-wrap text-sm">{record.notes}</p>
      <button
        type="button"
        onClick={onClose}
        className="block text-xs underline"
      >
        Close
      </button>
    </section>
  );
}
