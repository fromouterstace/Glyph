import { parseDocument } from 'htmlparser2';
import render from 'dom-serializer';
import { isTag, isText, type ChildNode, type Text } from 'domhandler';
import type { SequenceStep } from '@workspace/api-zod';
import { sanitizeEmailHtml } from './email-html';

export type SequenceFields = {
  firstName: string;
  lastName: string;
  fullName: string;
  company: string;
  email: string;
};
export class PersonalizationError extends Error {}
const tokenPattern = () => /\{\{[ \t\u00a0]*([^{}\r\n]+?)[ \t\u00a0]*\}\}/g;
function fieldKey(label: string): keyof SequenceFields {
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
      throw new PersonalizationError(
        'Unsupported field. Use {{First name}}, {{Last name}}, {{Full name}}, {{COMPANY}} or {{Email}}.',
      );
  }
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
function valueFor(label: string, fields: SequenceFields) {
  const key = fieldKey(label);
  const value = fields[key]?.trim();
  if (!value)
    throw new PersonalizationError(
      `Missing ${key} for a recipient. Supply that field before enrollment.`,
    );
  if (/\p{Cc}/u.test(value) || value.includes('{{') || value.includes('}}'))
    throw new PersonalizationError(
      `The ${key} value cannot safely be used in sequence copy.`,
    );
  return value;
}
function renderText(text: string, fields: SequenceFields) {
  tokenMatches(text);
  return text.replace(tokenPattern(), (_token, label: string) =>
    valueFor(label, fields),
  );
}
function renderHtml(html: string, fields: SequenceFields) {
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
  for (const match of tokenMatches(text).reverse()) {
    const start = match.index;
    const end = start + match[0].length;
    const value = valueFor(match[1], fields);
    for (const segment of segments) {
      if (segment.end <= start || segment.start >= end) continue;
      const from = Math.max(start, segment.start) - segment.start;
      const to = Math.min(end, segment.end) - segment.start;
      segment.node.data =
        segment.node.data.slice(0, from) +
        (segment.start <= start ? value : '') +
        segment.node.data.slice(to);
    }
  }
  return sanitizeEmailHtml(render(document));
}
export function renderSequenceSteps(
  steps: SequenceStep[],
  fields: SequenceFields,
): SequenceStep[] {
  return steps.map((step, index) => {
    try {
      const subject = renderText(step.subject, fields);
      const body = renderText(step.body, fields);
      const bodyHtml =
        step.bodyHtml == null
          ? step.bodyHtml
          : renderHtml(step.bodyHtml, fields);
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
        ...step,
        subject,
        body,
        ...(bodyHtml === undefined ? {} : { bodyHtml }),
      };
    } catch (error) {
      if (error instanceof PersonalizationError)
        throw new PersonalizationError(`Step ${index + 1}: ${error.message}`);
      throw error;
    }
  });
}
export function validateSequencePlaceholders(steps: SequenceStep[]) {
  renderSequenceSteps(steps, {
    firstName: 'X',
    lastName: 'X',
    fullName: 'X',
    company: 'X',
    email: 'X',
  });
}
