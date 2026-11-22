export type CrmEvidence = {
  sent: number;
  opens: number;
  clicks: number;
  replies: number;
  booked: number;
};

/** User-defined terminology. Signals are approximate, never proof of a human reader. */
export function automaticCrmStage(evidence: CrmEvidence): string | null {
  if (evidence.booked > 0) return 'Sales Qualified Lead';
  if (evidence.replies > 0) return 'Sales Lead';
  if (evidence.sent > 0 && evidence.opens + evidence.clicks > 0)
    return 'GTM Qualified Lead';
  if (evidence.sent > 0) return 'GTM Lead';
  return null;
}

export const opportunityStages = new Set([
  'Sales Opportunity',
  'Sales Qualified Opportunity',
  'Closed Opportunity',
  'Sales Opportunity Nurture',
  'Sales Opportunity Ghost',
  'Marketing Qualified Opportunity',
  'Marketing Opportunity',
]);
