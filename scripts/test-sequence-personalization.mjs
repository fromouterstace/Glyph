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
const greeting = '{{Lead.FirstName ?? Lead.Company + " Team"}}';
test('threaded follow-ups inherit the selected first subject and do not resolve unused subjects', () => {
  const templates = [
    step({ subject: 'Hello {{First name}}', body: 'First' }),
    step({ subject: '{{Lead.Unused__c}}', body: 'Follow-up' }),
    step({
      subject: 'Ignored legacy subject',
      body: 'Third',
      variantB: { subject: '{{Lead.Unused_B__c}}', body: 'Third B' },
    }),
  ];
  const rendered = renderSequenceSteps(templates, fields);
  assert.deepEqual(
    rendered.map((copy) => copy.subject),
    ['Hello Ada', 'Hello Ada', 'Hello Ada'],
  );
  assert.equal(rendered[2].variantB.subject, 'Hello Ada');
  assert.deepEqual(referencedSalesforceFields(templates), []);
  assert.equal(templates[1].subject, '{{Lead.Unused__c}}');
});

test('variant preview resolves both copies, discovers their fields and escapes HTML', () => {
  const steps = [
    step({
      subject: 'A {{Lead.FirstName}}',
      body: '{{Lead.Company}}',
      variantB: {
        subject: 'B {{Lead.Title}}',
        body: '{{Lead.Custom__c ?? "there"}}',
        bodyHtml: '<p>{{Lead.Custom__c ?? "there"}}</p>',
      },
    }),
  ];
  const values = {
    ...fields,
    salesforce: {
      firstname: 'Ada',
      company: 'Acme',
      title: 'CTO',
      custom__c: '<team>',
    },
  };
  assert.deepEqual(
    referencedSalesforceFields(steps).sort(),
    ['FirstName', 'Company', 'Title', 'Custom__c'].sort(),
  );
  const [rendered] = renderSequenceSteps(steps, values);
  assert.equal(rendered.subject, 'A Ada');
  assert.equal(rendered.variantB.subject, 'B CTO');
  assert.equal(rendered.variantB.bodyHtml, '<p>&lt;team&gt;</p>');
  assert.throws(
    () =>
      validateSequencePlaceholders([
        step({ variantB: { subject: 'B {{', body: 'Text' } }),
      ]),
    PersonalizationError,
  );
});

function fallbackCopy(values, expression = greeting) {
  return renderSequenceSteps(
    [
      step({
        subject: 'Greeting',
        body: `Hey ${expression},`,
        bodyHtml: `<p>Hey ${expression},</p>`,
      }),
    ],
    { ...fields, salesforce: values },
  )[0];
}
test('configured field fallback uses Company Team only for null, absent, empty or whitespace FirstName', () => {
  for (const firstName of [null, undefined, '', ' \t\n ']) {
    const copy = fallbackCopy({ firstname: firstName, company: 'Acme' });
    assert.equal(copy.body, 'Hey Acme Team,');
    assert.equal(copy.bodyHtml, '<p>Hey Acme Team,</p>');
  }
  assert.equal(fallbackCopy({ company: 'Acme' }).body, 'Hey Acme Team,');
  for (const name of ['Ada', '0', 'false'])
    assert.equal(
      fallbackCopy({ firstname: name, company: 'Acme' }).body,
      `Hey ${name},`,
    );
});
test('configured alternate text preserves JSON escapes, quotes, question marks and explicit spaces', () => {
  for (const text of [
    'there',
    '0',
    'false',
    'the "Acme" team',
    'R&D + friends ??',
    '\\Team',
  ]) {
    const expression = `{{Lead.FirstName ?? ${JSON.stringify(text)}}}`;
    assert.equal(
      fallbackCopy({ firstname: null }, expression).body,
      `Hey ${text},`,
    );
    assert.equal(
      fallbackCopy({ firstname: 'Ada' }, expression).body,
      'Hey Ada,',
    );
  }
  assert.equal(
    fallbackCopy({ firstname: null }, '{{First name ?? "there"}}').body,
    'Hey Ada,',
  );
  assert.equal(
    renderSequenceSteps(
      [
        step({
          subject: 'Greeting',
          body: 'Hey {{First name ?? Company + " Team"}},',
        }),
      ],
      { ...fields, firstName: '', company: 'Acme' },
    )[0].body,
    'Hey Acme Team,',
  );
});
test('fallback discovery includes both Salesforce fields even if the primary already has a value', () => {
  const steps = [
    step({ subject: '{{Lead.FirstName ?? Lead.Company}}', body: greeting }),
  ];
  assert.deepEqual(referencedSalesforceFields(steps).sort(), [
    'Company',
    'FirstName',
  ]);
  validateSequencePlaceholders(steps);
  assert.equal(
    fallbackCopy(
      { firstname: null, company: 'Acme' },
      '{{Lead.FirstName ?? Lead.Company}}',
    ).body,
    'Hey Acme,',
  );
});
test('a missing fallback field still blocks enrollment and never emits the suffix alone', () => {
  for (const company of [null, undefined, '', ' \t ']) {
    assert.throws(
      () => fallbackCopy({ firstname: null, company }),
      /Missing FirstName and its configured fallback/,
    );
  }
  assert.throws(
    () =>
      fallbackCopy(
        { firstname: null },
        '{{Lead.FirstName ?? Lead.Unknown__c + " Team"}}',
      ),
    PersonalizationError,
  );
});
test('fallback parsing rejects incomplete expressions, scripts, extra branches and blank alternate text', () => {
  for (const expression of [
    '{{Lead.FirstName ?? }}',
    '{{ ?? "there"}}',
    '{{Lead.FirstName ?? "}}',
    '{{Lead.FirstName ?? ""}}',
    '{{Lead.FirstName ?? "   "}}',
    '{{Lead.FirstName ?? Lead.Company + nope}}',
    '{{Lead.FirstName ?? Lead.Company ?? "there"}}',
    '{{Lead.FirstName ?? Lead.Company + " Team" + " More"}}',
    '{{Lead.FirstName ?? process.exit()}}',
    '{{Lead.FirstName ?? Contact.Name}}',
    '{{Lead.FirstName ?? "there" trailing}}',
  ])
    assert.throws(
      () => fallbackCopy({ firstname: null, company: 'Acme' }, expression),
      PersonalizationError,
    );
});
test('fallback values remain escaped rich text, handle split tokens and preserve body line breaks', () => {
  const copy = fallbackCopy({ firstname: null, company: 'Acme & Friends' });
  assert.equal(copy.bodyHtml, '<p>Hey Acme &amp; Friends Team,</p>');
  const split = renderSequenceSteps(
    [
      step({
        subject: 'Greeting',
        body: greeting,
        bodyHtml:
          '<p>Hey {{Lead.FirstName ?? <strong>Lead.Company</strong> + &quot; Team&quot;}}</p>',
      }),
    ],
    { ...fields, salesforce: { firstname: null, company: 'Acme' } },
  )[0];
  assert.ok(split.bodyHtml.includes('Hey Acme Team'));
  assert.ok(!split.bodyHtml.includes('{{'));
  const multiline = fallbackCopy(
    { firstname: null },
    '{{Lead.FirstName ?? "Hi\\nTeam"}}',
  );
  assert.equal(multiline.body, 'Hey Hi\nTeam,');
  assert.ok(multiline.bodyHtml.includes('Hi<br'));
});
test('fallbacks do not bypass header, recursive-template, control character or length safety', () => {
  for (const text of [
    'Bad\\nBcc: other@example.invalid',
    'Bad\\u0001',
    '{{Lead.Email}}',
  ]) {
    const expression = `{{Lead.FirstName ?? "${text}"}}`;
    assert.throws(
      () =>
        renderSequenceSteps([step({ subject: expression, body: 'Hello' })], {
          ...fields,
          salesforce: { firstname: null },
        }),
      PersonalizationError,
    );
  }
  assert.throws(
    () => fallbackCopy({ firstname: null, company: 'X'.repeat(20000) }),
    /length limits/,
  );
  assert.throws(
    () =>
      renderSequenceSteps(
        [
          step({
            subject: 'Greeting',
            body: greeting,
            bodyHtml: `<a href="${greeting}">Open</a>`,
          }),
        ],
        { ...fields, salesforce: { firstname: null, company: 'Acme' } },
      ),
    PersonalizationError,
  );
});
test('dispatch requires resolved snapshots even when a raw token has a literal fallback', () => {
  for (const patch of [
    { subject: '{{First name ?? "there"}}', body: 'Hello' },
    { subject: 'Hello', body: 'Hey {{First name ?? "there"}}' },
    {
      subject: 'Hello',
      body: 'Hello',
      bodyHtml:
        '<p>Hey &#123;&#123;First name ?? &quot;there&quot;&#125;&#125;</p>',
    },
  ]) {
    assert.throws(
      () =>
        renderSequenceSteps([step(patch)], fields, { requireResolved: true }),
      /Unresolved personalization/,
    );
  }
  assert.equal(
    renderSequenceSteps(
      [
        step({
          subject: 'Hello',
          body: 'Hey Acme Team',
          bodyHtml: '<p>Hey Acme Team</p>',
        }),
      ],
      fields,
      { requireResolved: true },
    )[0].body,
    'Hey Acme Team',
  );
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
