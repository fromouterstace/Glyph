import { useState } from 'react';
import {
  usePreviewSalesforceSequence,
  type SalesforceLead,
  type SalesforceLeadPage,
} from '@workspace/api-client-react';
import { EmailHtmlPreview } from '@/components/email-html-preview';
import { errorText } from '@/lib/glyph';

export function SalesforceCopyPreviewPage({
  data,
  unavailable,
  busy,
  sequenceId,
  pageKey,
}: {
  data?: SalesforceLeadPage;
  unavailable: boolean;
  busy: boolean;
  sequenceId: string;
  pageKey: string;
}) {
  if (!data || unavailable) return null;
  return (
    <SalesforceCopyPreview
      key={`${data.organizationId}/${pageKey}`}
      sequenceId={sequenceId}
      organizationId={data.organizationId}
      leads={data.leads}
      disabled={busy}
    />
  );
}

export function SalesforceCopyPreview({
  sequenceId,
  organizationId,
  leads,
  disabled,
  onPreviewChange,
}: {
  sequenceId: string;
  organizationId: string;
  leads: SalesforceLead[];
  disabled: boolean;
  onPreviewChange?: (ready: boolean) => void;
}) {
  const [leadId, setLeadId] = useState('');
  const preview = usePreviewSalesforceSequence();
  const eligible = leads.filter((lead) => !lead.disabledReason);
  const chosen = eligible.some((lead) => lead.id === leadId) ? leadId : '';
  return (
    <section
      className="space-y-2 border border-border p-3"
      aria-label="Salesforce personalized copy preview"
    >
      <h3 className="font-semibold">Preview personalized copy</h3>
      <p className="text-xs text-muted-foreground">
        Previews your saved sequence, not unsaved edits. Uses this Lead’s
        Salesforce values; no email is sent or scheduled. Available in Preview.
      </p>
      <div className="flex flex-wrap gap-2">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Preview recipient</span>
          <select
            aria-label="Preview recipient"
            value={chosen}
            disabled={disabled || preview.isPending}
            onChange={(event) => {
              setLeadId(event.target.value);
              preview.reset();
              onPreviewChange?.(false);
            }}
            className="w-full border border-input bg-background p-2"
          >
            <option value="">Choose a Lead from this page</option>
            {eligible.map((lead) => (
              <option key={lead.id} value={lead.id}>
                {lead.email} · {lead.company || 'No company'}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={disabled || !chosen || preview.isPending}
          className="border border-border px-3 py-2 disabled:opacity-40"
          onClick={() =>
            preview.mutate(
              {
                data: { sequenceId, organizationId, leadId: chosen },
              },
              { onSuccess: () => onPreviewChange?.(true) },
            )
          }
        >
          {preview.isPending ? 'Preparing preview…' : 'Preview saved copy'}
        </button>
      </div>
      {preview.isError && <p role="alert">{errorText(preview.error)}</p>}
      {preview.data && (
        <div className="space-y-3" aria-live="polite">
          <p>Saved copy for {preview.data.recipientEmail}</p>
          {preview.data.steps.map((step, index) => (
            <article
              key={index}
              className="space-y-2 border-t border-border pt-2"
            >
              <h4 className="font-semibold">
                {`Step ${index + 1}`}
                {step.variantB
                  ? ' · A/B test'
                  : index > 0
                    ? ' · threaded follow-up'
                    : `: ${step.subject}`}
              </h4>
              <PreviewCopy
                label={step.variantB ? 'Variant A' : undefined}
                subject={step.subject}
                body={step.body}
                bodyHtml={step.bodyHtml}
                followUp={index > 0}
              />
              {step.variantB && (
                <PreviewCopy
                  label="Variant B"
                  subject={step.variantB.subject}
                  body={step.variantB.body}
                  bodyHtml={step.variantB.bodyHtml}
                  followUp={index > 0}
                />
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function PreviewCopy({
  label,
  subject,
  body,
  bodyHtml,
  followUp,
}: {
  label?: string;
  subject: string;
  body: string;
  bodyHtml?: string | null;
  followUp?: boolean;
}) {
  return (
    <div className="space-y-2 border border-border p-3">
      {label && <h5 className="text-xs font-semibold">{label}</h5>}
      <p className="text-sm font-semibold">
        Subject:{' '}
        {followUp ? 'Same as the first email’s assigned subject' : subject}
      </p>
      {bodyHtml ? (
        <EmailHtmlPreview html={bodyHtml} />
      ) : (
        <p className="whitespace-pre-wrap">{body}</p>
      )}
    </div>
  );
}
