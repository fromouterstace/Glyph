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
  if (!hit || hit.value === null || hit.value === '') return null;
  return hit.value;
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
