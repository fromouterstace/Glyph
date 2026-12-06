import type { SequenceCreationWizardState } from '@/hooks/use-sequence-creation-wizard';
import { SEQUENCE_SALESFORCE_ORGANIZATION_ID } from '@/lib/sequence-salesforce-organization';

export function AudienceReadiness({
  wizard,
}: {
  wizard: SequenceCreationWizardState;
}) {
  const reasons: string[] = [];
  if (!wizard.sequenceName)
    reasons.push('Enter a sequence name in Sequence details above.');
  if (!wizard.leads.organizationId)
    reasons.push(
      wizard.leads.observedOrganizationId
        ? `The returned Salesforce organization does not match the pinned organization ${SEQUENCE_SALESFORCE_ORGANIZATION_ID}. Check the connected Salesforce account.`
        : `Load Leads from the connected Salesforce organization ${SEQUENCE_SALESFORCE_ORGANIZATION_ID}. Its identity must be verified; the pinned ID alone does not grant access.`,
    );
  if (!wizard.leads.selectedIds.length)
    reasons.push('Select at least one eligible Lead.');
  if (wizard.busy) reasons.push('Wait for the current operation to finish.');
  if (!reasons.length) return null;
  return (
    <div
      id="sequence-audience-readiness"
      role="status"
      data-testid="status-audience-readiness"
      className="mt-4 border border-border bg-muted/30 p-3 text-xs text-muted-foreground"
    >
      <p className="font-semibold">Before you can continue to copy:</p>
      <ul className="mt-1 list-disc space-y-1 pl-4">
        {reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </div>
  );
}
