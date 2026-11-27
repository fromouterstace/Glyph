import test from 'node:test';
import assert from 'node:assert/strict';
import {
  renderSequenceSteps,
  validateSequencePlaceholders,
  PersonalizationError,
  referencedSalesforceFields,
} from '../artifacts/api-server/src/lib/sequence-personalization.ts';

const fields = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  fullName: 'Ada Lovelace',
  company: 'Analytical Engines',
  email: 'ada@example.invalid',
};
const step = (patch = {}) => ({
  subject: "{{COMPANY}}'s launch",
  body: 'Hey {{First name}}, {{LastName}} / {{Full name}} / {{Email}}',
  delayHours: 24,
  ...patch,
});
test('exact requested placeholders, API names, whitespace and case aliases personalize each recipient', () => {
  const first = renderSequenceSteps([step()], fields)[0];
  assert.equal(first.subject, "Analytical Engines's launch");
  assert.equal(
    first.body,
    'Hey Ada, Lovelace / Ada Lovelace / ada@example.invalid',
  );
  const second = renderSequenceSteps(
    [
      step({
        body: '{{ first_name }} {{LAST-NAME}} {{name}} {{companyname}} {{emailaddress}}',
      }),
    ],
    { ...fields, firstName: 'Grace', company: 'Computing' },
  )[0];
  assert.equal(second.subject, "Computing's launch");
  assert.match(second.body, /^Grace Lovelace Ada Lovelace Computing ada@/);
  assert.equal(second.delayHours, 24);
});
test('plain, nullable and absent HTML remain supported without mutating templates', () => {
  for (const bodyHtml of [undefined, null, '<p>Unchanged</p>']) {
    const original = step({
      subject: 'Hello',
      body: 'Prepared copy',
      ...(bodyHtml === undefined ? {} : { bodyHtml }),
    });
    const copy = structuredClone(original);
    assert.deepEqual(renderSequenceSteps([original], fields)[0], original);
    assert.deepEqual(original, copy);
  }
});
test('rich text replaces tokens even across inline formatting and preserves safe links', () => {
  const result = renderSequenceSteps(
    [
      step({
        bodyHtml:
          '<p>Hey {{<strong>First</strong> name}}, <em>{{COMPANY}}</em>. <a href="https://example.invalid">Here</a></p>',
      }),
    ],
    fields,
  )[0];
  assert.match(result.bodyHtml, /Hey Ada/);
  assert.match(result.bodyHtml, /<em>Analytical Engines<\/em>/);
  assert.match(result.bodyHtml, /href="https:\/\/example.invalid"/);
  assert.doesNotMatch(result.bodyHtml, /\{\{|\}\}/);
});
test('HTML entity encoded tokens are decoded and resolved as text', () => {
  const result = renderSequenceSteps(
    [step({ bodyHtml: '<p>&#123;&#123;FirstName&#125;&#125;</p>' })],
    fields,
  )[0];
  assert.equal(result.bodyHtml, '<p>Ada</p>');
});
test('Salesforce values are escaped as literal HTML text rather than markup', () => {
  const result = renderSequenceSteps(
    [step({ bodyHtml: '<p>{{COMPANY}}</p>' })],
    { ...fields, company: '<img src=x onerror=alert(1)> & Sons' },
  )[0];
  assert.match(result.bodyHtml, /&lt;img/);
  assert.doesNotMatch(result.bodyHtml, /<img|<script/);
});
test('repeated and adjacent tokens resolve once without interpreting replacement syntax', () => {
  const result = renderSequenceSteps(
    [
      step({
        body: '{{FirstName}}{{FirstName}} {{COMPANY}}',
        bodyHtml: '<p>{{FirstName}}{{FirstName}} {{COMPANY}}</p>',
      }),
    ],
    { ...fields, company: '$& $1' },
  )[0];
  assert.equal(result.body, 'AdaAda $& $1');
  assert.equal(result.bodyHtml, '<p>AdaAda $&amp; $1</p>');
});
for (const patch of [
  { body: '{{Unknown}}' },
  { body: '{{constructor}}' },
  { body: '{{First name}' },
  { body: 'Company}}' },
  { bodyHtml: '<p>{{First</p><p>name}}</p>' },
  { bodyHtml: '<a href="https://example.invalid/{{COMPANY}}">Here</a>' },
  { bodyHtml: '<p title="{{COMPANY}}">Hi</p>' },
])
  test(`rejects unresolved or unsupported placeholder context ${JSON.stringify(patch)}`, () => {
    assert.throws(
      () => renderSequenceSteps([step(patch)], fields),
      PersonalizationError,
    );
  });
test('required missing values, control characters and recursive templates cannot reach email', () => {
  for (const company of [
    '',
    '  ',
    'Acme\r\nBcc: other@example.invalid',
    '{{FirstName}}',
  ]) {
    assert.throws(
      () => renderSequenceSteps([step()], { ...fields, company }),
      PersonalizationError,
    );
  }
});
test('expanded subject, text and HTML length limits are enforced', () => {
  const values = { ...fields, company: 'C'.repeat(255) };
  for (const patch of [
    { subject: '{{COMPANY}}'.repeat(4) },
    { body: '{{COMPANY}}'.repeat(80) },
    { bodyHtml: `<p>${'{{COMPANY}}'.repeat(200)}</p>` },
    { subject: '\r\n' },
  ]) {
    assert.throws(
      () => renderSequenceSteps([step(patch)], values),
      PersonalizationError,
    );
  }
});
test('save-time validation recognizes fields without requiring real recipient values', () => {
  assert.doesNotThrow(() =>
    validateSequencePlaceholders([
      step({ bodyHtml: '<p>{{First name}} at {{COMPANY}}</p>' }),
    ]),
  );
  assert.throws(
    () => validateSequencePlaceholders([step({ body: '{{Invalid field}}' })]),
    PersonalizationError,
  );
});
test('unexpected programming errors are not disguised as missing merge values', () => {
  assert.throws(
    () => renderSequenceSteps([step({ body: undefined })], fields),
    TypeError,
  );
});
test('discovers standard and custom API names without maintaining a whitelist', () => {
  const steps = [
    step({
      body: '{{Title}} {{Lead.Custom_Notes__c}}',
      bodyHtml: '<p>{{lead.custom_notes__c}} {{Lead.AnnualRevenue}}</p>',
    }),
  ];
  assert.doesNotThrow(() => validateSequencePlaceholders(steps));
  assert.deepEqual(
    referencedSalesforceFields(steps).sort(),
    ['Title', 'Custom_Notes__c', 'custom_notes__c', 'AnnualRevenue'].sort(),
  );
  const rendered = renderSequenceSteps(steps, {
    ...fields,
    salesforce: {
      title: 'Engineer',
      custom_notes__c: 'Private notes',
      annualrevenue: '0',
    },
  })[0];
  assert.equal(rendered.body, 'Engineer Private notes');
  assert.equal(rendered.bodyHtml, '<p>Private notes 0</p>');
});
test('custom values preserve false and zero, and multiline values remain hard breaks', () => {
  const rendered = renderSequenceSteps(
    [
      step({
        body: '{{Lead.Flag__c}} {{Lead.Amount__c}} {{Lead.Notes__c}}',
        bodyHtml: '<p><strong>{{Lead.Notes__c}}</strong></p>',
      }),
    ],
    {
      ...fields,
      salesforce: {
        flag__c: 'false',
        amount__c: '0',
        notes__c: 'Line one\n\nLine two',
      },
    },
  )[0];
  assert.equal(rendered.body, 'false 0 Line one\n\nLine two');
  assert.match(
    rendered.bodyHtml,
    /<p><strong>Line one<br\s*\/?><br\s*\/?>Line two<\/strong><\/p>/,
  );
});
test('unavailable custom fields and prototype names never produce fallback values', () => {
  assert.throws(
    () => renderSequenceSteps([step({ body: '{{Lead.Missing__c}}' })], fields),
    /Missing Missing__c/,
  );
  assert.throws(
    () => renderSequenceSteps([step({ body: '{{constructor}}' })], fields),
    PersonalizationError,
  );
  assert.throws(
    () =>
      renderSequenceSteps([step({ body: '{{Contact.FirstName}}' })], fields),
    PersonalizationError,
  );
});
