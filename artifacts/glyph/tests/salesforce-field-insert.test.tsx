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
function readRecord() {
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
  ];
}
const h = vi.hoisted(() => ({
  admin: true,
  fieldsError: null as unknown,
  values: [] as Array<{ name: string; value: string | null }>,
  readError: null as unknown,
  calls: [] as string[],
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
  expect(screen.getAllByTestId(/^button-insert-field-/).length).toBe(62);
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
