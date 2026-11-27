import type {
  SalesforceField,
  SalesforceFieldValue,
} from '@workspace/api-client-react';

export type FieldTarget = 'subject' | 'body';

/** The one Salesforce record chosen for a web compose session. */
export type RecordSource = {
  organizationId: string;
  objectName: string;
  objectLabel: string;
  recordId: string;
  recordLabel: string;
};

export type InlineInsertion = { id: string; text: string };

/** Case-insensitive search across label, API name and type. No cap. */
export function filterFields(fields: SalesforceField[], query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return fields;
  return fields.filter((f) =>
    [f.label, f.name, f.type].some((v) => v.toLowerCase().includes(q)),
  );
}

/**
 * Returns the literal text to insert, or null when Salesforce has no value.
 * "false" and "0" are real values and are inserted as-is.
 */
export function fieldValueText(
  values: SalesforceFieldValue[],
  name: string,
): string | null {
  const hit = values.find((v) => v.name === name);
  if (!hit || isBlankValue(hit.value)) return null;
  return hit.value;
}

/** Null, empty and whitespace-only are blank; "0" and "false" are not. */
export function isBlankValue(value: string | null | undefined) {
  return value === null || value === undefined || value.trim() === '';
}

export type FallbackConfig =
  | { kind: 'none' }
  | { kind: 'text'; text: string }
  | { kind: 'field'; field: string; suffix: string };

export const NO_FALLBACK: FallbackConfig = { kind: 'none' };

// Control characters other than tab and newline are never safe in copy.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/;

function unsafeText(text: string, what: string): string | null {
  if (text.includes('{{') || text.includes('}}'))
    return `${what} cannot contain {{ or }}. Remove the double braces.`;
  if (CONTROL.test(text))
    return `${what} contains a hidden control character. Retype it.`;
  return null;
}

/** Returns an actionable error, or null when the fallback can be used. */
export function fallbackError(
  config: FallbackConfig,
  primary: string,
  fields: SalesforceField[] | null,
): string | null {
  if (config.kind === 'none') return null;
  if (config.kind === 'text') {
    if (!config.text.trim()) return 'Enter the alternate text, or choose None.';
    return unsafeText(config.text, 'Alternate text');
  }
  if (!fields)
    return 'Salesforce fields did not load, so the fallback field cannot be checked. Retry or choose None.';
  if (!config.field)
    return 'Choose the fallback Salesforce field, or choose None.';
  if (!fields.some((f) => f.name === config.field))
    return `Fallback field ${config.field} is not readable on this object. Choose another.`;
  if (config.field === primary)
    return 'The fallback field must differ from the field you insert.';
  return unsafeText(config.suffix, 'Suffix');
}

/**
 * Sequence token with at most one fallback, e.g.
 * {{Lead.FirstName ?? Lead.Company + " Team"}} or {{Lead.FirstName ?? "there"}}.
 */
export function fallbackToken(
  objectName: string,
  primary: string,
  config: FallbackConfig,
): string {
  const head = `${objectName}.${primary}`;
  if (config.kind === 'none') return `{{${head}}}`;
  if (config.kind === 'text')
    return `{{${head} ?? ${JSON.stringify(config.text)}}}`;
  const suffix = config.suffix ? ` + ${JSON.stringify(config.suffix)}` : '';
  return `{{${head} ?? ${objectName}.${config.field}${suffix}}}`;
}

/** Fields to read in one request for a primary field and its fallback. */
export function fallbackReadNames(primary: string, config: FallbackConfig) {
  return config.kind === 'field' && config.field !== primary
    ? [primary, config.field]
    : [primary];
}

/**
 * Resolves literal draft text. The suffix is never inserted on its own:
 * when both the primary and the fallback field are blank, nothing resolves.
 */
export function resolveFallback(
  values: SalesforceFieldValue[],
  primary: string,
  config: FallbackConfig,
): { text: string; usedFallback: boolean } | null {
  const main = fieldValueText(values, primary);
  if (main !== null) return { text: main, usedFallback: false };
  if (config.kind === 'text') return { text: config.text, usedFallback: true };
  if (config.kind !== 'field') return null;
  const alt = fieldValueText(values, config.field);
  return alt === null
    ? null
    : { text: alt + config.suffix, usedFallback: true };
}

/** Subjects are single-line: collapse any line breaks into spaces. */
export function subjectText(text: string) {
  return text.replace(/\s*\r?\n\s*/g, ' ');
}

/** Splices text into a value at a selection. Returns null if over max. */
export function spliceAt(
  value: string,
  selection: { start: number; end: number },
  text: string,
  max?: number,
): { value: string; caret: number } | null {
  const start = Math.min(selection.start, value.length);
  const end = Math.min(Math.max(selection.end, start), value.length);
  const next = value.slice(0, start) + text + value.slice(end);
  if (max !== undefined && next.length > max) return null;
  return { value: next, caret: start + text.length };
}

/** TipTap inline nodes: literal text runs separated by hard breaks. */
export function inlineTextContent(text: string) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  return lines.flatMap((line, i) => [
    ...(i > 0 ? [{ type: 'hardBreak' }] : []),
    ...(line ? [{ type: 'text', text: line }] : []),
  ]);
}
