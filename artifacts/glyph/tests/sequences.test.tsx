import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  sequences: [] as Array<{
    id: string;
    name: string;
    status: string;
    steps: unknown[];
    createdAt: string;
  }>,
  create: vi.fn(),
  enroll: vi.fn(),
  update: vi.fn(),
  updateEnrollment: vi.fn(),
}));
vi.mock('@workspace/api-client-react', async (orig) => ({
  ...(await orig<object>()),
  useListSequences: () => ({
    data: { sequences: h.sequences },
    isLoading: false,
    isError: false,
  }),
  useCreateSequence: () => ({ mutate: h.create, isPending: false }),
  useEnrollSequenceContacts: () => ({ mutate: h.enroll, isPending: false }),
  useUpdateSequence: () => ({ mutate: h.update, isPending: false }),
  useUpdateSequenceEnrollment: () => ({
    mutate: h.updateEnrollment,
    isPending: false,
  }),
}));
import { ContactEnrollBar } from '../src/components/contact-enroll-bar';
import { SequenceControls } from '../src/components/sequence-controls';
import { SequenceEnrollments } from '../src/components/sequence-enrollments';
import SequencesPage from '../src/pages/sequences';
import { enrollmentActions, parseSteps } from '../src/lib/sequences';

const wrap = (ui: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>,
  );
const seq = (id: string, status: string) => ({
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
  expect(screen.getByRole('alert').textContent).toContain('published app');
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
  fireEvent.change(screen.getByTestId('input-step-body-0'), {
    target: { value: 'Body' },
  });
  fireEvent.click(screen.getByTestId('button-save-sequence'));
  expect(h.create.mock.calls[0][0]).toEqual({
    data: {
      name: 'Intro',
      steps: [{ subject: 'Hello', body: 'Body', delayHours: 0 }],
    },
  });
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
  expect(screen.getByTestId('text-enrollment-error-e1').textContent).toBe(
    'Gmail disconnected',
  );
  fireEvent.click(screen.getByTestId('button-enrollment-active-e1'));
  expect(h.updateEnrollment.mock.calls[0][0]).toEqual({
    id: 'e1',
    data: { status: 'active' },
  });
});
