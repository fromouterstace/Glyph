import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { SalesforceFieldInsert } from '@/components/salesforce-field-insert';
import { SequenceStepsEditor } from '@/components/sequence-steps-editor';
import { RichEmailEditor } from '@/components/rich-email-editor';
import type { StepDraft } from '@/lib/sequences';
import { useComposeFields } from '@/hooks/use-compose-fields';
import {
  fieldValueText,
  filterFields,
  inlineTextContent,
  spliceAt,
  fallbackError,
  fallbackToken,
  resolveFallback,
  type RecordSource,
} from '@/lib/salesforce-fields';

const ORG = '00D000000000001AAA';
const REC = '001000000000001AAA';
const field = (name: string, label: string, custom = false) => ({
  name,
  label,
  type: 'string',
  custom,
  token: `{{Lead.${name}}}`,
});
function readRecord(v?: { data: { fieldNames: string[] } }) {
  if (v) h.reads.push(v.data.fieldNames);
  if (h.pendingRead) return h.pendingRead;
  return h.readError
    ? Promise.reject(h.readError)
    : Promise.resolve({ organizationId: ORG, recordId: REC, values: h.values });
}
function allFields() {
  return [
    ...Array.from({ length: 60 }, (_, i) =>
      field(`F${i}__c`, `Filler ${i}`, true),
    ),
    field('Industry', 'Industry'),
    field('Tier__c', 'Customer tier', true),
    field('FirstName', 'First Name'),
    field('Company', 'Company'),
  ];
}
const h = vi.hoisted(() => ({
  admin: true,
  fieldsError: null as unknown,
  values: [] as Array<{ name: string; value: string | null }>,
  readError: null as unknown,
  calls: [] as string[],
  reads: [] as string[][],
  pendingRead: null as Promise<{
    values: Array<{ name: string; value: string | null }>;
  }> | null,
}));
vi.mock('@clerk/react', () => ({ useUser: () => ({ user: { id: 'u1' } }) }));
vi.mock('@workspace/api-client-react', async (orig) => ({
  ...(await orig<object>()),
  useGetSystemAccess: () => {
    h.calls.push('access');
    return { data: { isSystemAdmin: h.admin }, isPending: false };
  },
  useListSalesforceObjects: () => ({
    isPending: false,
    data: {
      organizationId: ORG,
      objects: [{ name: 'Account', label: 'Account' }],
    },
  }),
  useListSalesforceFields: (p: { objectName: string }) => {
    h.calls.push(`fields:${p.objectName}`);
    if (h.fieldsError)
      return {
        isPending: false,
        isError: true,
        error: h.fieldsError,
        refetch: vi.fn(),
      };
    return {
      isPending: false,
      data: {
        organizationId: ORG,
        objectName: p.objectName,
        fields: allFields(),
      },
    };
  },
  useListSalesforceRecords: () => ({
    isPending: false,
    data: {
      organizationId: ORG,
      objectName: 'Account',
      records: [{ id: REC, label: 'Harbor Mills' }],
      nextAfter: null,
    },
  }),
  useReadSalesforceRecordFields: () => ({ mutateAsync: readRecord }),
}));

beforeEach(() => {
  h.admin = true;
  h.fieldsError = null;
  h.readError = null;
  h.pendingRead = null;
  h.values = [];
  h.calls = [];
  h.reads = [];
  Object.defineProperty(Range.prototype, 'getClientRects', {
    configurable: true,
    value: () => [],
  });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
    }),
  });
  Object.defineProperty(document, 'elementFromPoint', {
    configurable: true,
    value: () => null,
  });
});
afterEach(() => cleanup());

const editorOf = (el: HTMLElement) =>
  (el as HTMLElement & { editor: Editor }).editor;

it('keeps false and zero, rejects missing values, searches without a cap', () => {
  const values = [
    { name: 'A', value: 'false' },
    { name: 'B', value: '0' },
    { name: 'C', value: null },
    { name: 'D', value: '' },
  ];
  expect(fieldValueText(values, 'A')).toBe('false');
  expect(fieldValueText(values, 'B')).toBe('0');
  expect(fieldValueText(values, 'C')).toBeNull();
  expect(fieldValueText(values, 'D')).toBeNull();
  expect(fieldValueText(values, 'Z')).toBeNull();
  const many = Array.from({ length: 120 }, (_, i) =>
    field(`X${i}`, `Thing ${i}`),
  );
  expect(filterFields(many, 'thing')).toHaveLength(120);
  expect(spliceAt('Hello world', { start: 6, end: 11 }, 'Ada')).toEqual({
    value: 'Hello Ada',
    caret: 9,
  });
  expect(spliceAt('abc', { start: 1, end: 1 }, 'xyz', 4)).toBeNull();
  expect(inlineTextContent('a\nb')).toEqual([
    { type: 'text', text: 'a' },
    { type: 'hardBreak' },
    { type: 'text', text: 'b' },
  ]);
});

it('does not load Salesforce metadata until Insert field is opened', () => {
  render(
    <SalesforceFieldInsert
      mode="lead"
      targets={[{ id: 'body', label: 'Body' }]}
      onInsert={vi.fn()}
    />,
  );
  expect(h.calls).toEqual([]);
  fireEvent.click(screen.getByTestId('button-insert-field'));
  expect(h.calls).toContain('fields:Lead');
});

it('shows permission and provider errors explicitly', () => {
  h.admin = false;
  const view = render(
    <SalesforceFieldInsert
      mode="lead"
      targets={[{ id: 'body', label: 'Body' }]}
      onInsert={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByTestId('button-insert-field'));
  expect(screen.getByTestId('text-field-permission').textContent).toMatch(
    /system admins/,
  );
  view.unmount();
  h.admin = true;
  h.fieldsError = { status: 502, data: { error: 'Salesforce is unavailable' } };
  render(
    <SalesforceFieldInsert
      mode="lead"
      targets={[{ id: 'body', label: 'Body' }]}
      onInsert={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByTestId('button-insert-field'));
  expect(screen.getByTestId('text-field-list-error').textContent).toMatch(
    /Salesforce is unavailable/,
  );
});

it('inserts a custom Lead token at the sequence subject caret and into the body', () => {
  let steps: StepDraft[] = [
    {
      subject: 'Hi there',
      body: '',
      bodyHtml: '',
      delayHours: '0',
      editorKey: 'k',
    },
  ];
  const onChange = vi.fn((next: StepDraft[]) => {
    steps = next;
    view.rerender(<SequenceStepsEditor steps={steps} onChange={onChange} />);
  });
  const view = render(
    <SequenceStepsEditor steps={steps} onChange={onChange} />,
  );
  expect(screen.queryByText(/custom fields are not supported/i)).toBeNull();
  const subject = screen.getByTestId(
    'input-step-subject-0',
  ) as HTMLInputElement;
  subject.setSelectionRange(3, 3);
  fireEvent.select(subject);
  fireEvent.click(screen.getByTestId('button-step-insert-field-0'));
  fireEvent.change(screen.getByTestId('input-field-search'), {
    target: { value: 'tier' },
  });
  expect(screen.getAllByTestId(/^button-insert-field-/)).toHaveLength(1);
  fireEvent.click(screen.getByTestId('button-insert-field-Tier__c'));
  expect(steps[0].subject).toBe('Hi {{Lead.Tier__c}}there');
  fireEvent.click(screen.getByTestId('button-field-target-body'));
  fireEvent.change(screen.getByTestId('input-field-search'), {
    target: { value: '' },
  });
  expect(screen.getAllByTestId(/^button-insert-field-/).length).toBe(64);
  fireEvent.click(screen.getByTestId('button-insert-field-Industry'));
  expect(steps[0].body).toContain('{{Lead.Industry}}');
});

it('reads one chosen record and inserts literal values, refusing missing ones', async () => {
  const onInsert = vi.fn((_t: string, _x: string) => null);
  let source: RecordSource | null = null;
  const ui = () => (
    <SalesforceFieldInsert
      mode="record"
      source={source}
      onSourceChange={(s) => {
        source = s;
        view.rerender(ui());
      }}
      targets={[{ id: 'body', label: 'Body' }]}
      onInsert={onInsert}
    />
  );
  const view = render(ui());
  fireEvent.click(screen.getByTestId('button-insert-field'));
  fireEvent.change(screen.getByTestId('select-salesforce-object'), {
    target: { value: 'Account' },
  });
  fireEvent.click(screen.getByTestId(`button-pick-record-${REC}`));
  expect(screen.getByTestId('text-chosen-record').textContent).toContain(
    'Harbor Mills',
  );
  h.values = [{ name: 'Tier__c', value: '0' }];
  await act(async () => {
    fireEvent.click(screen.getByTestId('button-insert-field-Tier__c'));
  });
  expect(onInsert).toHaveBeenLastCalledWith('body', '0');
  h.values = [{ name: 'Industry', value: null }];
  await act(async () => {
    fireEvent.click(screen.getByTestId('button-insert-field-Industry'));
  });
  expect(onInsert).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('text-field-insert-notice').textContent).toMatch(
    /empty on Harbor Mills/,
  );
  h.readError = { status: 403, data: { error: 'Field not readable' } };
  await act(async () => {
    fireEvent.click(screen.getByTestId('button-insert-field-Industry'));
  });
  expect(screen.getByTestId('text-field-insert-notice').textContent).toMatch(
    /Field not readable/,
  );
});

it('inserts literal HTML-looking, multiline values at the body caret', () => {
  const onChange = vi.fn();
  const view = render(
    <RichEmailEditor value="<p>Hello world</p>" onChange={onChange} />,
  );
  const e2 = editorOf(screen.getByTestId('input-body'));
  act(() => {
    e2.commands.setTextSelection({ from: 7, to: 12 });
  });
  view.rerender(
    <RichEmailEditor
      value="<p>Hello world</p>"
      onChange={onChange}
      inlineInsert={{ id: '1', text: '<b>Ada</b>\nLine 2' }}
    />,
  );
  const html = e2.getHTML();
  expect(html).toContain('Hello &lt;b&gt;Ada&lt;/b&gt;<br>Line 2');
  expect(html).not.toContain('world');
  expect(screen.getByTestId('input-body').querySelector('b')).toBeNull();
});
it('reports pending reads and ignores a value arriving after the picker closes', async () => {
  let resolve!: (value: {
    values: Array<{ name: string; value: string | null }>;
  }) => void;
  h.pendingRead = new Promise((done) => {
    resolve = done;
  });
  const onInsert = vi.fn();
  const onPendingChange = vi.fn();
  render(
    <SalesforceFieldInsert
      mode="record"
      source={{
        organizationId: ORG,
        objectName: 'Account',
        objectLabel: 'Account',
        recordId: REC,
        recordLabel: 'Harbor Mills',
      }}
      onSourceChange={vi.fn()}
      targets={[{ id: 'body', label: 'Body' }]}
      onInsert={onInsert}
      onPendingChange={onPendingChange}
    />,
  );
  fireEvent.click(screen.getByTestId('button-insert-field'));
  fireEvent.click(screen.getByTestId('button-insert-field-Industry'));
  expect(onPendingChange).toHaveBeenLastCalledWith(true);
  expect(
    (screen.getByTestId('button-change-record') as HTMLButtonElement).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByTestId('button-insert-field'));
  expect(onPendingChange).toHaveBeenLastCalledWith(false);
  await act(async () => {
    resolve({ values: [{ name: 'Industry', value: 'Stale value' }] });
  });
  expect(onInsert).not.toHaveBeenCalled();
});

it('keeps Calendar insertions appended as paragraphs at the end', () => {
  const onChange = vi.fn();
  const view = render(
    <RichEmailEditor value="<p>Hello world</p>" onChange={onChange} />,
  );
  const ed = editorOf(screen.getByTestId('input-body'));
  act(() => {
    ed.commands.setTextSelection(3);
  });
  view.rerender(
    <RichEmailEditor
      value="<p>Hello world</p>"
      onChange={onChange}
      insert={{ id: 'c', text: 'Pick a time' }}
    />,
  );
  expect(ed.getHTML()).toBe('<p>Hello world</p><p>Pick a time</p>');
});

it('compose insertions only touch subject/body, never recipients, and respect reply/length', () => {
  const setSubject = vi.fn();
  const onEdit = vi.fn();
  const { result, rerender } = renderHook(
    (p: { reply: boolean; subject: string }) =>
      useComposeFields({
        subject: p.subject,
        reply: p.reply,
        setSubject,
        onEdit,
      }),
    { initialProps: { reply: false, subject: 'Intro' } },
  );
  act(() => {
    result.current.setSource({
      organizationId: ORG,
      objectName: 'Account',
      objectLabel: 'Account',
      recordId: REC,
      recordLabel: 'Harbor Mills',
    });
  });
  expect(result.current.insert('subject', ' for\nHarbor')).toBeNull();
  expect(setSubject).toHaveBeenLastCalledWith('Intro for Harbor');
  expect(result.current.insert('subject', 'x'.repeat(300))).toMatch(
    /200 characters/,
  );
  act(() => {
    result.current.insert('body', 'false');
  });
  expect(result.current.insertion?.text).toBe('false');
  expect(result.current.source?.recordLabel).toBe('Harbor Mills');
  rerender({ reply: true, subject: 'Re: Intro' });
  expect(result.current.insert('subject', 'x')).toMatch(/Reply subjects/);
  expect(Object.keys(result.current)).not.toContain('recipients');
});

const v = (pairs: Record<string, string | null>) =>
  Object.entries(pairs).map(([name, value]) => ({ name, value }));
const team = { kind: 'field' as const, field: 'Company', suffix: ' Team' };

it('builds one-fallback sequence tokens with JSON-escaped literals', () => {
  expect(fallbackToken('Lead', 'FirstName', { kind: 'none' })).toBe(
    '{{Lead.FirstName}}',
  );
  expect(fallbackToken('Lead', 'FirstName', team)).toBe(
    '{{Lead.FirstName ?? Lead.Company + " Team"}}',
  );
  expect(fallbackToken('Lead', 'FirstName', { ...team, suffix: '' })).toBe(
    '{{Lead.FirstName ?? Lead.Company}}',
  );
  expect(
    fallbackToken('Lead', 'FirstName', { kind: 'text', text: 'a "b" \\c\nd' }),
  ).toBe('{{Lead.FirstName ?? "a \\"b\\" \\\\c\\nd"}}');
});

it('resolves primary, alternate text and field+suffix, never suffix alone', () => {
  expect(
    resolveFallback(v({ FirstName: 'Ada' }), 'FirstName', team)?.text,
  ).toBe('Ada');
  expect(resolveFallback(v({ FirstName: '0' }), 'FirstName', team)?.text).toBe(
    '0',
  );
  expect(
    resolveFallback(v({ FirstName: 'false' }), 'FirstName', team)?.text,
  ).toBe('false');
  expect(
    resolveFallback(
      v({ FirstName: '  ', Company: 'Harbor' }),
      'FirstName',
      team,
    )?.text,
  ).toBe('Harbor Team');
  expect(
    resolveFallback(v({ FirstName: null, Company: ' ' }), 'FirstName', team),
  ).toBeNull();
  expect(resolveFallback(v({ FirstName: '' }), 'FirstName', team)).toBeNull();
  expect(
    resolveFallback(v({ FirstName: '' }), 'FirstName', {
      kind: 'text',
      text: 'there',
    })?.text,
  ).toBe('there');
  expect(
    resolveFallback(v({ FirstName: '' }), 'FirstName', { kind: 'none' }),
  ).toBeNull();
});

it('validates fallback config with actionable errors', () => {
  const fs = allFields();
  expect(fallbackError({ kind: 'text', text: '  ' }, 'FirstName', fs)).toMatch(
    /Enter the alternate text/,
  );
  expect(
    fallbackError({ kind: 'text', text: 'a {{b}}' }, 'FirstName', fs),
  ).toMatch(/\{\{/);
  expect(
    fallbackError({ kind: 'text', text: 'a\u0007' }, 'FirstName', fs),
  ).toMatch(/control/);
  expect(
    fallbackError({ kind: 'text', text: '<b>hi</b>' }, 'FirstName', fs),
  ).toBeNull();
  expect(fallbackError({ ...team, field: '' }, 'FirstName', fs)).toMatch(
    /Choose the fallback/,
  );
  expect(fallbackError({ ...team, field: 'Nope' }, 'FirstName', fs)).toMatch(
    /not readable/,
  );
  expect(fallbackError(team, 'Company', fs)).toMatch(/must differ/);
  expect(fallbackError(team, 'FirstName', null)).toMatch(/did not load/);
});

it('inserts a Lead fallback token from the example and refuses blank literals', () => {
  const onInsert = vi.fn((_t: string, _x: string) => null);
  render(
    <SalesforceFieldInsert
      mode="lead"
      targets={[{ id: 'body', label: 'Body' }]}
      onInsert={onInsert}
    />,
  );
  fireEvent.click(screen.getByTestId('button-insert-field'));
  fireEvent.click(screen.getByTestId('button-insert-field-FirstName'));
  expect(onInsert).toHaveBeenLastCalledWith('body', '{{Lead.FirstName}}');
  fireEvent.click(screen.getByTestId('button-fallback-example'));
  fireEvent.click(screen.getByTestId('button-insert-field-FirstName'));
  expect(onInsert).toHaveBeenLastCalledWith(
    'body',
    '{{Lead.FirstName ?? Lead.Company + " Team"}}',
  );
  fireEvent.click(screen.getByTestId('button-fallback-text'));
  fireEvent.click(screen.getByTestId('button-insert-field-FirstName'));
  expect(onInsert).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId('text-field-insert-notice').textContent).toMatch(
    /Enter the alternate text/,
  );
});

const account = (recordId = REC, objectName = 'Account'): RecordSource => ({
  organizationId: ORG,
  objectName,
  objectLabel: objectName,
  recordId,
  recordLabel: 'Harbor Mills',
});

it('reads primary and fallback together and inserts literal fallback text in compose', async () => {
  const onInsert = vi.fn((_t: string, _x: string) => null);
  render(
    <SalesforceFieldInsert
      mode="record"
      source={account()}
      onSourceChange={vi.fn()}
      targets={[{ id: 'body', label: 'Body' }]}
      onInsert={onInsert}
    />,
  );
  fireEvent.click(screen.getByTestId('button-insert-field'));
  fireEvent.click(screen.getByTestId('button-fallback-field'));
  fireEvent.change(screen.getByTestId('select-fallback-field'), {
    target: { value: 'Company' },
  });
  fireEvent.change(screen.getByTestId('input-fallback-suffix'), {
    target: { value: ' Team' },
  });
  h.values = v({ FirstName: '   ', Company: 'Harbor' });
  await act(async () => {
    fireEvent.click(screen.getByTestId('button-insert-field-FirstName'));
  });
  expect(h.reads).toEqual([['FirstName', 'Company']]);
  expect(onInsert).toHaveBeenLastCalledWith('body', 'Harbor Team');
  h.values = v({ FirstName: null, Company: null });
  await act(async () => {
    fireEvent.click(screen.getByTestId('button-insert-field-FirstName'));
  });
  expect(onInsert).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('text-field-insert-notice').textContent).toMatch(
    /so is the fallback/,
  );
});

it('locks fallback edits during reads and resets them only for a new object', async () => {
  let resolve!: (x: {
    values: Array<{ name: string; value: string | null }>;
  }) => void;
  h.pendingRead = new Promise((done) => {
    resolve = done;
  });
  const ui = (src: RecordSource) => (
    <SalesforceFieldInsert
      mode="record"
      source={src}
      onSourceChange={vi.fn()}
      targets={[{ id: 'body', label: 'Body' }]}
      onInsert={vi.fn(() => null)}
    />
  );
  const view = render(ui(account()));
  fireEvent.click(screen.getByTestId('button-insert-field'));
  fireEvent.click(screen.getByTestId('button-fallback-text'));
  fireEvent.click(screen.getByTestId('button-insert-field-Industry'));
  expect(screen.getByTestId('text-field-insert-notice').textContent).toMatch(
    /alternate text/,
  );
  fireEvent.change(screen.getByTestId('input-fallback-text'), {
    target: { value: 'there' },
  });
  fireEvent.click(screen.getByTestId('button-insert-field-Industry'));
  expect(
    (screen.getByTestId('fieldset-field-fallback') as HTMLFieldSetElement)
      .disabled,
  ).toBe(true);
  await act(async () => {
    resolve({ values: v({ Industry: 'Mills' }) });
  });
  view.rerender(ui(account('001000000000002AAA')));
  expect(
    screen.getByTestId('button-fallback-text').getAttribute('aria-checked'),
  ).toBe('true');
  view.rerender(ui(account(REC, 'Contact')));
  expect(
    screen.getByTestId('button-fallback-none').getAttribute('aria-checked'),
  ).toBe('true');
});
