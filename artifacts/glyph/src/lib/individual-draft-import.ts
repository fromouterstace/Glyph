import type {
  IndividualImportDraft,
  IndividualImportInput,
} from '@workspace/api-client-react';

export type DraftImportFile = {
  format: 'glyph-individual-drafts-v1';
  externalId: string;
  organizationId: string;
  drafts: IndividualImportDraft[];
};
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown, max: number, empty = false): value is string =>
  typeof value === 'string' && value.length <= max && (empty || !!value.trim());
const validSource = (value: unknown) => {
  if (!text(value, 2048)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
};
function validDraft(value: unknown): value is IndividualImportDraft {
  return (
    record(value) &&
    typeof value.leadId === 'string' &&
    /^00Q[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(value.leadId) &&
    text(value.researchSummary, 4000, true) &&
    Array.isArray(value.researchSources) &&
    value.researchSources.length <= 10 &&
    value.researchSources.every(validSource) &&
    Array.isArray(value.steps) &&
    value.steps.length >= 1 &&
    value.steps.length <= 12 &&
    value.steps.every(
      (step) =>
        record(step) &&
        text(step.subject, 998) &&
        !/[\r\n\p{Cc}]/u.test(step.subject) &&
        text(step.body, 20000) &&
        !/\p{Cc}/u.test(step.body.replace(/[\t\r\n]/g, '')) &&
        typeof step.delayDays === 'number' &&
        Number.isInteger(step.delayDays) &&
        step.delayDays >= 0 &&
        step.delayDays <= 365,
    )
  );
}
function validImportIdentity(value: Record<string, unknown>) {
  return (
    value.format === 'glyph-individual-drafts-v1' &&
    typeof value.externalId === 'string' &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
      value.externalId,
    ) &&
    typeof value.organizationId === 'string' &&
    /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/.test(value.organizationId)
  );
}
export function parseDraftImport(
  raw: string,
  validationMessage = 'Choose a valid Glyph individual-drafts JSON file with 1–200 unique leads.',
): DraftImportFile {
  const value: unknown = JSON.parse(raw);
  if (
    !record(value) ||
    !validImportIdentity(value) ||
    !Array.isArray(value.drafts) ||
    value.drafts.length < 1 ||
    value.drafts.length > 200 ||
    !value.drafts.every(validDraft) ||
    new Set(value.drafts.map((d) => d.leadId.slice(0, 15))).size !==
      value.drafts.length
  ) {
    throw new Error(validationMessage);
  }
  return value as DraftImportFile;
}

export function draftImportRequests(
  file: DraftImportFile,
  batchName = 'Individual lead cohort',
): IndividualImportInput[] {
  const normalizedName = batchName.trim();
  if (!normalizedName || normalizedName.length > 120)
    throw new Error('Enter a cohort name of 1–120 characters.');
  const base = {
    externalId: file.externalId,
    batchName: normalizedName,
    organizationId: file.organizationId,
    leadIds: file.drafts.map((draft) => draft.leadId),
  };
  const chunks: IndividualImportDraft[][] = [];
  for (const draft of file.drafts) {
    if (
      new TextEncoder().encode(
        JSON.stringify({ ...base, drafts: [draft], complete: false }),
      ).length > 450_000
    ) {
      throw new Error('One sequence is too large for a safe import request.');
    }
    const last = chunks.at(-1);
    if (
      !last ||
      last.length === 10 ||
      new TextEncoder().encode(
        JSON.stringify({ ...base, drafts: [...last, draft], complete: false }),
      ).length > 450_000
    ) {
      chunks.push([draft]);
    } else last.push(draft);
  }
  return chunks.map((drafts, index) => ({
    ...base,
    drafts,
    complete: index === chunks.length - 1,
  }));
}
