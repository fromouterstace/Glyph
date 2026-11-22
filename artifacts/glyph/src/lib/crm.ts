import {
  CrmStage,
  getListCrmRecordsQueryKey,
  type CrmInput,
  type CrmRecord,
} from '@workspace/api-client-react';

export type CrmSection = 'leads' | 'opportunities';
export type Outcome = 'Lost' | 'Won';

export const CRM_PREFIX = getListCrmRecordsQueryKey()[0];

export const STAGES: CrmStage[] = Object.values(CrmStage);

/** User-defined glossary. Wording is the owner's, kept verbatim. */
export const STAGE_INFO: Record<
  CrmStage,
  { short: string; text: string; auto: boolean }
> = {
  'GTM Lead': { short: 'GTML', text: 'Emailed POC.', auto: true },
  'GTM Qualified Lead': {
    short: 'GTMQL',
    text: 'GTML interacts with email (clicks/opens) but no reply.',
    auto: true,
  },
  'Sales Lead': {
    short: 'SL',
    text: 'POC replies but no booking.',
    auto: true,
  },
  'Sales Qualified Lead': { short: 'SQL', text: 'Booked chat.', auto: true },
  'Sales Opportunity': { short: 'SO', text: 'SQL post chat.', auto: false },
  'Sales Qualified Opportunity': {
    short: 'SQO',
    text: 'Contract out and/or negotiation.',
    auto: false,
  },
  'Closed Opportunity': { short: 'CO', text: 'Lost/Won.', auto: false },
  'Sales Opportunity Nurture': {
    short: 'SON',
    text: 'Post chat, considering decision.',
    auto: false,
  },
  'Sales Opportunity Ghost': {
    short: 'SOG',
    text: 'Ghosts post chat.',
    auto: false,
  },
  'GTM Nurture': { short: 'GTMN', text: 'MQL/GTML/GTMQL.', auto: false },
  'Marketing Qualified Lead': {
    short: 'MQL',
    text: 'Email collected from site.',
    auto: false,
  },
  'Marketing Lead': {
    short: 'ML',
    text: 'Email collected from site.',
    auto: false,
  },
  'Marketing Qualified Opportunity': {
    short: 'MQO',
    text: 'Meeting booked from site.',
    auto: false,
  },
  'Marketing Opportunity': {
    short: 'MO',
    text: 'Meeting booked from site.',
    auto: false,
  },
};

export const isOpportunityStage = (s: CrmStage) => s.includes('Opportunity');

export const sectionStages = (section: CrmSection) =>
  STAGES.filter((s) => isOpportunityStage(s) === (section === 'opportunities'));

export type Draft = {
  stage: CrmStage | null;
  outcome: Outcome | null;
  notes: string;
};

export const draftOf = (r: CrmRecord): Draft => ({
  stage: r.manual ? r.stage : null,
  outcome: r.closedOutcome,
  notes: r.notes,
});

export function draftError(d: Draft): string | null {
  if (d.stage === 'Closed Opportunity' && !d.outcome)
    return 'Closed Opportunity needs an outcome: Lost or Won.';
  if (d.notes.length > 10000) return 'Notes are limited to 10,000 characters.';
  return null;
}

export const toInput = (d: Draft): CrmInput => ({
  stage: d.stage,
  closedOutcome: d.stage === 'Closed Opportunity' ? d.outcome : null,
  notes: d.notes,
});

export const sameDraft = (a: Draft, b: Draft) =>
  a.stage === b.stage &&
  (a.stage === 'Closed Opportunity' ? a.outcome === b.outcome : true) &&
  a.notes === b.notes;

export const domainOf = (email: string) =>
  email.includes('@') ? email.split('@').pop()!.toLowerCase() : '';
