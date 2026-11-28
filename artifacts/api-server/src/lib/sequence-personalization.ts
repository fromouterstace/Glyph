import { parseDocument } from 'htmlparser2';
import render from 'dom-serializer';
import { Element, Text, isTag, isText, type ChildNode } from 'domhandler';
import type { SequenceStep } from '@workspace/api-zod';
import { sanitizeEmailHtml } from './email-html';

export type SequenceFields = {
  firstName: string;
  lastName: string;
  fullName: string;
  company: string;
  email: string;
  salesforce?: Record<string, string | null>;
};
type RenderOptions = {
  validateOnly?: boolean;
  references?: Set<string>;
  requireResolved?: boolean;
};
type FieldKey =
  Exclude<keyof SequenceFields, 'salesforce'> | { apiName: string };
type Fallback = { text: string } | { field: string; suffix: string };
export class PersonalizationError extends Error {}
const tokenPattern = () => /\{\{[ \t\u00a0]*([^{}\r\n]+?)[ \t\u00a0]*\}\}/g;
function fieldKey(label: string): FieldKey {
  if (/^Lead\.[A-Za-z][A-Za-z0-9_]{0,79}$/i.test(label.trim()))
    return { apiName: label.trim().slice(5) };
  switch (label.toLowerCase().replace(/[\s_-]/g, '')) {
    case 'firstname':
      return 'firstName';
    case 'lastname':
      return 'lastName';
    case 'name':
    case 'fullname':
      return 'fullName';
    case 'company':
    case 'companyname':
      return 'company';
    case 'email':
    case 'emailaddress':
      return 'email';
    default:
      if (/^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(label.trim()))
        return { apiName: label.trim() };
      throw new PersonalizationError(
        'Invalid field placeholder. Use Insert field to choose a Salesforce Lead field.',
      );
  }
}
function quotedFallback(text: string): string {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== 'string') throw new Error('Not a quoted string');
    return value;
  } catch {
    throw new PersonalizationError(
      'Invalid fallback text. Use a double-quoted string or Insert field.',
    );
  }
}
function fieldExpression(label: string): {
  primary: string;
  fallback?: Fallback;
} {
  const divider = label.indexOf('??');
  if (divider < 0) return { primary: label };
  const primary = label.slice(0, divider).trim();
  const alternate = label.slice(divider + 2).trim();
  if (alternate.startsWith('"')) {
    const text = quotedFallback(alternate);
    if (!text.trim())
      throw new PersonalizationError('Fallback text cannot be blank.');
    return { primary, fallback: { text } };
  }
  const match = alternate.match(/^([^+?]+?)(?:\s*\+\s*("(?:[^"\\]|\\.)*"))?$/);
  if (!match)
    throw new PersonalizationError(
      'Invalid fallback. Choose alternate text or a field with an optional quoted suffix.',
    );
  return {
    primary,
    fallback: {
      field: match[1].trim(),
      suffix: match[2] === undefined ? '' : quotedFallback(match[2]),
    },
  };
}
function referencedKey(label: string, options: RenderOptions) {
  const key = fieldKey(label);
  if (typeof key !== 'string') options.references?.add(key.apiName);
  return key;
}
function readFieldValue(key: FieldKey, fields: SequenceFields) {
  const dynamic = fields.salesforce ?? {};
  const raw =
    typeof key === 'string'
      ? fields[key]
      : Object.hasOwn(dynamic, key.apiName.toLowerCase())
        ? dynamic[key.apiName.toLowerCase()]
        : null;
  return raw?.replace(/\r\n?/g, '\n').trim() || null;
}
function fallbackValue(
  fallback: Fallback,
  alternate: FieldKey | null,
  fields: SequenceFields,
) {
  if ('text' in fallback) return fallback.text.replace(/\r\n?/g, '\n');
  if (!alternate) return null;
  const backup = readFieldValue(alternate, fields);
  return backup ? backup + fallback.suffix : null;
}
function safePersonalizationValue(
  value: string | null,
  name: string,
  hasFallback: boolean,
) {
  if (!value)
    throw new PersonalizationError(
      `Missing ${name}${hasFallback ? ' and its configured fallback' : ''} for a recipient. Supply that field before enrollment.`,
    );
  if (
    /\p{Cc}/u.test(value.replaceAll('\n', '').replaceAll('\t', '')) ||
    value.includes('{{') ||
    value.includes('}}')
  )
    throw new PersonalizationError(
      `The ${name} value cannot safely be used in sequence copy.`,
    );
  return value;
}
function tokenMatches(text: string) {
  const matches = [...text.matchAll(tokenPattern())];
  const remainder = text.replace(tokenPattern(), '');
  if (remainder.includes('{{') || remainder.includes('}}'))
    throw new PersonalizationError(
      'A personalization placeholder is incomplete or split across paragraphs.',
    );
  return matches;
}
function valueFor(
  label: string,
  fields: SequenceFields,
  options: RenderOptions,
) {
  if (options.requireResolved)
    throw new PersonalizationError(
      'Unresolved personalization in saved enrollment copy. Review this enrollment before sending.',
    );
  const { primary, fallback } = fieldExpression(label);
  const key = referencedKey(primary, options);
  // Discover and validate both branches, even when the primary is populated.
  const alternate =
    fallback && 'field' in fallback
      ? referencedKey(fallback.field, options)
      : null;
  if (options.validateOnly) return 'X';
  const name = typeof key === 'string' ? key : key.apiName;
  let value = readFieldValue(key, fields);
  if (!value && fallback) value = fallbackValue(fallback, alternate, fields);
  return safePersonalizationValue(value, name, !!fallback);
}
function renderText(
  text: string,
  fields: SequenceFields,
  options: RenderOptions,
) {
  tokenMatches(text);
  return text.replace(tokenPattern(), (_token, label: string) =>
    valueFor(label, fields, options),
  );
}
function renderHtml(
  html: string,
  fields: SequenceFields,
  options: RenderOptions,
) {
  const document = parseDocument(html);
  const segments: Array<{ node: Text; start: number; end: number }> = [];
  let text = '';
  function collect(nodes: ChildNode[]) {
    for (const node of nodes) {
      if (isText(node)) {
        const start = text.length;
        text += node.data;
        segments.push({ node, start, end: text.length });
      } else if (isTag(node)) {
        if (
          Object.values(node.attribs).some(
            (value) => value.includes('{{') || value.includes('}}'),
          )
        )
          throw new PersonalizationError(
            'Personalization is supported in message text, not links or HTML attributes.',
          );
        collect(node.children);
        if (['p', 'div', 'li', 'br'].includes(node.name)) text += '\n';
      }
    }
  }
  collect(document.children);
  // Work right-to-left against original offsets. Tokens split by bold/italic
  // spans still resolve, while Salesforce values remain escaped text nodes.
  const multiline = new Set<Text>();
  for (const match of tokenMatches(text).reverse()) {
    const start = match.index;
    const end = start + match[0].length;
    const value = valueFor(match[1], fields, options);
    for (const segment of segments) {
      if (segment.end <= start || segment.start >= end) continue;
      const from = Math.max(start, segment.start) - segment.start;
      const to = Math.min(end, segment.end) - segment.start;
      segment.node.data =
        segment.node.data.slice(0, from) +
        (segment.start <= start ? value : '') +
        segment.node.data.slice(to);
      if (segment.start <= start && value.includes('\n'))
        multiline.add(segment.node);
    }
  }
  for (const node of multiline) {
    const parent = node.parent;
    if (!parent) continue;
    const children: ChildNode[] = [];
    node.data.split('\n').forEach((line, index) => {
      if (index) children.push(new Element('br', {}));
      if (line) children.push(new Text(line));
    });
    children.forEach((child) => {
      child.parent = parent;
    });
    parent.children.splice(parent.children.indexOf(node), 1, ...children);
  }
  return sanitizeEmailHtml(render(document));
}
export function renderSequenceSteps(
  steps: SequenceStep[],
  fields: SequenceFields,
  options: RenderOptions = {},
): SequenceStep[] {
  function renderCopy(copy: {
    subject: string;
    body: string;
    bodyHtml?: string | null;
  }) {
    const subject = renderText(copy.subject, fields, options);
    const body = renderText(copy.body, fields, options);
    const bodyHtml =
      copy.bodyHtml == null
        ? copy.bodyHtml
        : renderHtml(copy.bodyHtml, fields, options);
    if (
      !subject.trim() ||
      /[\r\n]/.test(subject) ||
      subject.length > 998 ||
      body.length > 20000 ||
      (bodyHtml?.length ?? 0) > 50000
    )
      throw new PersonalizationError(
        'Personalized copy exceeds email length limits or contains an invalid subject.',
      );
    return {
      subject,
      body,
      ...(bodyHtml === undefined ? {} : { bodyHtml }),
    };
  }
  return steps.map((step, index) => {
    // Every follow-up keeps the first email's subject. Resolve after A/B
    // assignment so a first-step variant's actual subject is inherited.
    if (index > 0)
      step = {
        ...step,
        subject: steps[0].subject,
        ...(step.variantB
          ? { variantB: { ...step.variantB, subject: steps[0].subject } }
          : {}),
      };
    try {
      const primary = renderCopy(step);
      const variantB = step.variantB ? renderCopy(step.variantB) : undefined;
      return {
        ...step,
        ...primary,
        ...(variantB ? { variantB } : {}),
      };
    } catch (error) {
      if (error instanceof PersonalizationError)
        throw new PersonalizationError(`Step ${index + 1}: ${error.message}`);
      throw error;
    }
  });
}
export function validateSequencePlaceholders(steps: SequenceStep[]) {
  renderSequenceSteps(
    steps,
    {
      firstName: 'X',
      lastName: 'X',
      fullName: 'X',
      company: 'X',
      email: 'X',
    },
    { validateOnly: true },
  );
}
export function referencedSalesforceFields(steps: SequenceStep[]) {
  const references = new Set<string>();
  renderSequenceSteps(
    steps,
    { firstName: '', lastName: '', fullName: '', company: '', email: '' },
    { validateOnly: true, references },
  );
  return [...references];
}
