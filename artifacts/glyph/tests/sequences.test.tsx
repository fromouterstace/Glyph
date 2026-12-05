import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import type { Editor } from '@tiptap/react';
import type { SequenceStatus } from '@workspace/api-client-react';
import { afterEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  sequences: [] as Array<{
    id: string;
    name: string;
    status: string;
    steps: unknown[];
    createdAt: string;
    canEdit?: boolean;
  }>,
  create: vi.fn(),
  enroll: vi.fn(),
  update: vi.fn(),
  updateEnrollment: vi.fn(),
  analytics: {
    total: {
      assigned: 0,
      sent: 0,
      replies: 0,
      messagesWithClicks: 0,
      pixelLoads: 0,
      messagesWithPixelLoads: 0,
    },
    steps: [],
    experiments: [] as Array<{
      step: number;
      experimentId: string;
      startedAt: string;
      current: boolean;
      variantA: Record<string, number>;
      variantB: Record<string, number>;
    }>,
  },
  published: true,
}));
vi.mock('@/lib/tracking-origin', async (orig) => ({
  ...(await orig<object>()),
  validTrackingOrigin: () => h.published,
}));
vi.mock('@workspace/api-client-react', async (orig) => ({
  ...(await orig<object>()),
  useListSequences: () => ({
    data: { sequences: h.sequences },
    isLoading: false,
    isError: false,
  }),
  useCreateSequence: () => ({ mutate: h.create, isPending: false }),
  useListSequenceGroups: () => ({
    data: { groups: [] },
    isSuccess: true,
    isError: false,
  }),
  useEnrollSequenceContacts: () => ({ mutate: h.enroll, isPending: false }),
  useUpdateSequence: () => ({ mutate: h.update, isPending: false }),
  useUpdateSequenceEnrollment: () => ({
    mutate: h.updateEnrollment,
    isPending: false,
  }),
  useGetSequenceAnalytics: () => ({
    data: h.analytics,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));
import { ContactEnrollBar } from '../src/components/contact-enroll-bar';
import { SequenceControls } from '../src/components/sequence-controls';
import { SequenceEnrollments } from '../src/components/sequence-enrollments';
import SequencesPage from '../src/pages/sequences';
import { SequenceStepsEditor } from '../src/components/sequence-steps-editor';
import { SequenceAnalytics } from '../src/components/sequence-analytics';
import { AutomationNotice } from '../src/components/sequence-bits';
import { SequenceAccess } from '../src/pages/sequence-detail';
import { enrollmentActions, parseSteps, toDrafts } from '../src/lib/sequences';

const stepEditor = (i: number) =>
  (
    within(screen.getByTestId(`input-step-body-${i}`)).getByRole(
      'textbox',
    ) as HTMLElement & { editor: Editor }
  ).editor;

const wrap = (ui: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>,
  );

it('explains the uncapped sequence count and separate enrollment limit', () => {
  wrap(<AutomationNotice />);
  expect(screen.getByTestId('text-sequence-rules').textContent).toContain(
    'No per-account sequence-count cap',
  );
  expect(screen.getByTestId('text-sequence-rules').textContent).toContain(
    '2,000 lifetime enrollments',
  );
});

it('shared active sequences cannot be chosen for enrollment', () => {
  h.sequences = [{ ...seq('foreign', 'active'), canEdit: false }];
  wrap(<ContactEnrollBar selected={['c1']} onClear={vi.fn()} />);
  expect(screen.queryByRole('option', { name: 'Seq foreign' })).toBeNull();
  expect(
    (screen.getByTestId('button-enroll-contacts') as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(h.enroll).not.toHaveBeenCalled();
});
it('explains why a paused sequence has no enrollment picker and how to enable it', () => {
  wrap(<SequenceAccess sequence={seq('paused', 'paused')} />);
  expect(screen.getByRole('status').textContent).toContain('Use Activate');
  expect(screen.getByRole('status').textContent).toContain('resumes');
  expect(screen.queryByTestId('sequence-add-recipients')).toBeNull();
});
it('explains that archived sequences cannot enroll and preserves shared read-only access', () => {
  const view = wrap(<SequenceAccess sequence={seq('archived', 'archived')} />);
  expect(screen.getByRole('status').textContent).toContain(
    'Create a new sequence',
  );
  view.rerender(
    <SequenceAccess
      sequence={{ ...seq('shared', 'paused'), canEdit: false }}
    />,
  );
  expect(screen.getByTestId('sequence-shared-readonly')).toBeTruthy();
  expect(screen.queryByTestId('sequence-enrollment-unavailable')).toBeNull();
});
it('prevents contact enrollment in Preview and explains the published-app handoff', () => {
  h.published = false;
  h.sequences = [seq('s1', 'active')];
  wrap(
    <ContactEnrollBar
      selected={['c1']}
      onClear={vi.fn()}
      targetSequenceId="s1"
    />,
  );
  const button = screen.getByTestId(
    'button-enroll-contacts',
  ) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.click(button);
  expect(h.enroll).not.toHaveBeenCalled();
  expect(
    screen
      .getByRole('link', {
        name: 'Open published Glyph sequences',
      })
      .getAttribute('href'),
  ).toBe('https://glyph.rocks/sequences');
  h.published = true;
});
const seq = (id: string, status: SequenceStatus) => ({
  id,
  name: `Seq ${id}`,
  status,
  steps: [{ subject: 's', body: 'b', delayHours: 0 }],
  createdAt: '2026-01-01T00:00:00.000Z',
});
afterEach(() => {
  cleanup();
  h.sequences = [];
  vi.clearAllMocks();
});

it('offers only active sequences and enrolls the selected contact ids', () => {
  h.sequences = [seq('a', 'active'), seq('p', 'paused'), seq('x', 'archived')];
  const onClear = vi.fn();
  wrap(<ContactEnrollBar selected={['c1', 'c2']} onClear={onClear} />);
  const select = screen.getByTestId(
    'select-enroll-sequence',
  ) as HTMLSelectElement;
  expect([...select.options].map((o) => o.value)).toEqual(['', 'a']);
  const btn = screen.getByTestId('button-enroll-contacts') as HTMLButtonElement;
  expect(btn.disabled).toBe(true);
  fireEvent.change(select, { target: { value: 'a' } });
  fireEvent.click(btn);
  expect(h.enroll.mock.calls[0][0]).toEqual({
    id: 'a',
    data: { contactIds: ['c1', 'c2'] },
  });
  act(() =>
    h.enroll.mock.calls[0][1].onError({
      status: 403,
      data: { error: 'Gmail send permission is missing.' },
    }),
  );
  expect(screen.getByRole('alert').textContent).toContain(
    'Gmail send permission',
  );
  fireEvent.click(btn);
  act(() =>
    h.enroll.mock.calls[1][1].onError({
      status: 409,
      data: { error: 'Unavailable in Preview.' },
    }),
  );
  expect(screen.getByRole('alert').textContent).not.toContain(
    'Automated mail runs only',
  );
});

it('pins the sequence-detail picker to its active sequence and refreshes history', () => {
  h.sequences = [seq('a', 'active'), seq('b', 'active')];
  const onClear = vi.fn();
  wrap(
    <ContactEnrollBar
      selected={['lead-contact']}
      onClear={onClear}
      targetSequenceId="b"
    />,
  );
  const select = screen.getByTestId(
    'select-enroll-sequence',
  ) as HTMLSelectElement;
  expect(select.value).toBe('b');
  expect(select.disabled).toBe(true);
  expect([...select.options].map((o) => o.value)).toEqual(['', 'b']);
  fireEvent.click(screen.getByTestId('button-enroll-contacts'));
  expect(h.enroll.mock.calls[0][0]).toEqual({
    id: 'b',
    data: { contactIds: ['lead-contact'] },
  });
  act(() => h.enroll.mock.calls[0][1].onSuccess({ enrolled: 1, skipped: 0 }));
  expect(onClear).toHaveBeenCalledOnce();
  expect(screen.getByRole('status').textContent).toContain('Enrolled 1');
});

it('does not enroll a paused target through another active sequence', () => {
  h.sequences = [seq('a', 'active'), seq('b', 'paused')];
  wrap(
    <ContactEnrollBar
      selected={['c1']}
      onClear={vi.fn()}
      targetSequenceId="b"
    />,
  );
  const button = screen.getByTestId(
    'button-enroll-contacts',
  ) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.click(button);
  expect(h.enroll).not.toHaveBeenCalled();
});

it('validates and creates a sequence from the list page', () => {
  wrap(<SequencesPage />);
  expect(screen.getByTestId('state-empty')).toBeTruthy();
  expect(screen.getByTestId('text-sequence-pacing').textContent).toContain(
    '1 email per minute',
  );
  expect(screen.getByTestId('text-sequence-pacing').textContent).toContain(
    '1,500 per rolling 24 hours',
  );
  expect(screen.getByTestId('text-preview-limit')).toBeTruthy();
  fireEvent.click(screen.getByTestId('button-new-sequence'));
  fireEvent.click(screen.getByTestId('button-save-sequence'));
  expect(screen.getByTestId('text-create-error').textContent).toBe(
    'Name the sequence.',
  );
  fireEvent.change(screen.getByTestId('input-sequence-name'), {
    target: { value: 'Intro' },
  });
  fireEvent.change(screen.getByTestId('input-step-subject-0'), {
    target: { value: 'Hello' },
  });
  act(() => {
    stepEditor(0).commands.setContent('<p>Body</p>');
  });
  fireEvent.click(screen.getByTestId('button-save-sequence'));
  expect(h.create.mock.calls[0][0]).toEqual({
    data: {
      name: 'Intro',
      steps: [
        {
          subject: 'Hello',
          body: 'Body',
          bodyHtml: '<p>Body</p>',
          delayHours: 0,
        },
      ],
    },
  });
});

it('preserves rich editor content through step reorder and removal', () => {
  function Harness() {
    const [steps, setSteps] = useState(
      toDrafts([
        {
          subject: 'First',
          body: 'One',
          bodyHtml: '<p><strong>One</strong></p>',
          delayHours: 0,
        },
        {
          subject: 'Second',
          body: 'Two',
          bodyHtml: '<p><em>Two</em></p>',
          delayHours: 2,
        },
      ]),
    );
    return <SequenceStepsEditor steps={steps} onChange={setSteps} />;
  }
  wrap(<Harness />);
  act(() => {
    stepEditor(0).commands.setContent('<p><strong>Edited one</strong></p>');
  });
  fireEvent.click(screen.getByTestId('button-step-down-0'));
  expect(stepEditor(0).getHTML()).toContain('<em>Two</em>');
  expect(stepEditor(1).getHTML()).toContain('<strong>Edited one</strong>');
  act(() => {
    stepEditor(0).commands.setContent(
      '<p><em>Edited two after moving</em></p>',
    );
  });
  expect(stepEditor(0).getHTML()).toContain('<em>Edited two after moving</em>');
  expect(stepEditor(1).getHTML()).toContain('<strong>Edited one</strong>');
  fireEvent.click(screen.getByTestId('button-step-remove-0'));
  expect(stepEditor(0).getHTML()).toContain('<strong>Edited one</strong>');
});

it('enables and edits variant B on every step, including newly added steps', () => {
  function Harness() {
    const [steps, setSteps] = useState(
      toDrafts([
        { subject: 'First', body: 'One', delayHours: 0 },
        { subject: 'Second', body: 'Two', delayHours: 2 },
      ]),
    );
    return <SequenceStepsEditor steps={steps} onChange={setSteps} />;
  }
  wrap(<Harness />);
  fireEvent.click(screen.getByTestId('checkbox-sequence-ab'));
  expect(screen.getByTestId('button-step-insert-field-0-b')).toBeTruthy();
  fireEvent.change(screen.getByTestId('input-step-subject-0-b'), {
    target: { value: 'Different opening' },
  });
  expect(
    (screen.getByTestId('input-step-subject-0-b') as HTMLInputElement).value,
  ).toBe('Different opening');
  expect(screen.getByTestId('button-step-insert-field-1-b')).toBeTruthy();
  fireEvent.click(screen.getByTestId('button-add-step'));
  expect(screen.getByTestId('button-step-insert-field-2-b')).toBeTruthy();
  fireEvent.click(screen.getByTestId('checkbox-sequence-ab'));
  expect(screen.queryByTestId('button-step-insert-field-0-b')).toBeNull();
  expect(screen.queryByTestId('button-step-insert-field-1-b')).toBeNull();
  expect(screen.queryByTestId('button-step-insert-field-2-b')).toBeNull();
});

it('follow-up editors reuse the original subject and save body-only variants', () => {
  const steps = toDrafts([
    { subject: 'Original {{First name}}', body: 'One', delayHours: 0 },
    {
      subject: '',
      body: 'Follow-up',
      delayHours: 2,
      variantB: { subject: '', body: 'Alternative follow-up' },
    },
  ]);
  wrap(<SequenceStepsEditor steps={steps} onChange={vi.fn()} />);
  expect(screen.queryByTestId('input-step-subject-1')).toBeNull();
  expect(screen.queryByTestId('input-step-subject-1-b')).toBeNull();
  expect(
    screen.getByTestId('text-step-thread-subject-1').textContent,
  ).toContain('first sequence email subject');
  expect(screen.getByTestId('button-step-insert-field-1-b')).toBeTruthy();
  const parsed = parseSteps(steps);
  expect(parsed.problem).toBeNull();
  expect(parsed.steps?.[1].subject).toBe('Original {{First name}}');
  expect(parsed.steps?.[1].variantB).toMatchObject({
    subject: 'Original {{First name}}',
    body: 'Alternative follow-up',
  });
});

function analyticsFixture() {
  return {
    total: {
      assigned: 10,
      sent: 8,
      replies: 3,
      messagesWithClicks: 3,
      pixelLoads: 16,
      messagesWithPixelLoads: 5,
    },
    steps: [],
    experiments: [
      {
        step: 1,
        experimentId: 'experiment-1',
        startedAt: '2026-01-01T00:00:00.000Z',
        current: true,
        variantA: {
          assigned: 5,
          sent: 4,
          replies: 2,
          messagesWithClicks: 1,
          pixelLoads: 9,
          messagesWithPixelLoads: 3,
        },
        variantB: {
          assigned: 5,
          sent: 4,
          replies: 1,
          messagesWithClicks: 2,
          pixelLoads: 7,
          messagesWithPixelLoads: 2,
        },
      },
    ],
  };
}

it('shows descriptive owner-only variant analytics with tracking caveats', () => {
  h.analytics = analyticsFixture();
  const sequence = {
    ...seq('experiment', 'active'),
    canEdit: true,
    steps: [
      {
        subject: 'A',
        body: 'Body',
        delayHours: 0,
        experimentId: 'experiment-1',
      },
    ],
  };
  const view = wrap(
    <SequenceAnalytics sequenceId="experiment" sequence={sequence as never} />,
  );
  expect(
    screen.getByRole('heading', { name: /Current copy test/ }),
  ).toBeTruthy();
  expect(screen.getByText(/privacy proxies or scanners/)).toBeTruthy();
  view.rerender(
    <QueryClientProvider client={new QueryClient()}>
      <SequenceAnalytics
        sequenceId="experiment"
        sequence={{ ...sequence, canEdit: false } as never}
      />
    </QueryClientProvider>,
  );
  expect(screen.queryByTestId('sequence-analytics')).toBeNull();
});

it('round-trips formatted snapshots without leaking editor keys and supports legacy text', () => {
  const original = [
    {
      subject: 'Hello',
      body: 'Offer',
      bodyHtml: '<p><b>Offer</b></p>',
      delayHours: 0,
    },
  ];
  expect(parseSteps(toDrafts(original)).steps).toEqual(original);
  const tested = [
    {
      ...original[0],
      variantB: {
        subject: 'Alternative',
        body: 'Another offer',
        bodyHtml: '<p><em>Another offer</em></p>',
      },
    },
  ];
  expect(parseSteps(toDrafts(tested)).steps).toEqual(tested);
  expect(
    parseSteps(toDrafts([{ subject: 'Old', body: '<legacy>', delayHours: 0 }]))
      .steps,
  ).toEqual([{ subject: 'Old', body: '<legacy>', delayHours: 0 }]);
  expect(
    parseSteps([
      { subject: 'S', body: 'B', bodyHtml: 'x'.repeat(50001), delayHours: '0' },
    ]).problem,
  ).toContain('formatting is too long');
});

it('rejects invalid step delays and caps steps at twelve', () => {
  expect(
    parseSteps([{ subject: 'a', body: 'b', delayHours: '1.5' }]).problem,
  ).toMatch(/whole number/);
  expect(
    parseSteps([
      { subject: 'a', body: 'b', delayHours: '0' },
      { subject: 'c', body: 'd', delayHours: '0' },
    ]).problem,
  ).toMatch(/Step 2 delay.*from 1/);
  expect(
    parseSteps([
      { subject: 'a', body: 'b', delayHours: '0' },
      { subject: 'c', body: 'd', delayHours: '1' },
    ]).problem,
  ).toBeNull();
  expect(
    parseSteps(Array(13).fill({ subject: 'a', body: 'b', delayHours: '1' }))
      .problem,
  ).toMatch(/12/);
});

it('requires explicit confirmation before archiving and blocks reactivation', () => {
  const view = wrap(
    <SequenceControls sequence={seq('p', 'paused') as never} />,
  );
  fireEvent.click(screen.getByTestId('button-activate-sequence'));
  expect(h.update.mock.calls[0][0]).toEqual({
    id: 'p',
    data: { status: 'active' },
  });
  fireEvent.click(screen.getByTestId('button-archive-sequence'));
  expect(h.update).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByTestId('button-archive-confirm'));
  expect(h.update.mock.calls[1][0]).toEqual({
    id: 'p',
    data: { status: 'archived' },
  });
  view.unmount();
  wrap(<SequenceControls sequence={seq('x', 'archived') as never} />);
  expect(screen.queryByTestId('button-activate-sequence')).toBeNull();
});

it('limits enrollment controls by status and links sent attempts', () => {
  expect(enrollmentActions('processing')).toEqual([]);
  expect(enrollmentActions('needs_attention')).toEqual(['cancelled']);
  expect(enrollmentActions('replied')).toEqual([]);
  wrap(
    <SequenceEnrollments
      sequenceId="s"
      enrollments={[
        {
          id: 'e1',
          sequenceId: 's',
          contactEmail: 'a@example.test',
          contactName: 'Ada',
          experimentVariant: 'B',
          status: 'paused',
          nextStep: 1,
          stepCount: 2,
          nextAt: '2026-01-02T00:00:00.000Z',
          lastError: 'Gmail disconnected',
          attempts: [{ step: 0, messageId: 'm1', status: 'sent' }],
        },
      ]}
    />,
  );
  expect(screen.getByTestId('link-attempt-e1-0').getAttribute('href')).toBe(
    '/emails/m1',
  );
  expect(screen.getByTestId('text-enrollment-variant-e1').textContent).toBe(
    'Variant B · all steps',
  );
  expect(screen.getByTestId('text-enrollment-error-e1').textContent).toBe(
    'Gmail disconnected',
  );
  fireEvent.click(screen.getByTestId('button-enrollment-active-e1'));
  expect(h.updateEnrollment.mock.calls[0][0]).toEqual({
    id: 'e1',
    data: { status: 'active' },
  });
});
