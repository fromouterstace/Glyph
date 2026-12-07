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
  groups: {
    data: { groups: [] as unknown[] },
    isSuccess: true,
    isError: false,
  } as Record<string, unknown>,
  sequences: [] as unknown[],
  candidates: [] as unknown[],
  create: vi.fn(),
  update: vi.fn(),
  control: vi.fn(),
  detail: {} as Record<string, unknown>,
  candidatesError: false,
}));
vi.mock('@workspace/api-client-react', async (orig) => ({
  ...(await orig<object>()),
  useListSequences: () => ({
    data: { sequences: h.sequences },
    isLoading: false,
    isError: false,
  }),
  useListSequenceGroups: () => h.groups,
  useListSequenceGroupCandidates: () => ({
    data: { sequences: h.candidates },
    isLoading: false,
    isError: h.candidatesError,
    error: new Error('Candidate lookup failed'),
    refetch: vi.fn(),
  }),
  useCreateSequenceGroup: () => ({ mutate: h.create, isPending: false }),
  useUpdateSequenceGroup: () => ({ mutate: h.update, isPending: false }),
  useControlSequenceGroup: () => ({ mutate: h.control, isPending: false }),
  useGetSequenceGroup: () => h.detail,
}));
import SequencesPage from '../src/pages/sequences';
import SequenceGroupPage from '../src/pages/sequence-group-detail';
import { SequenceGroupPicker } from '../src/components/sequence-group-picker';

const wrap = (ui: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>,
  );
const seq = (id: string) => ({
  id,
  name: `Seq ${id}`,
  status: 'active',
  steps: [],
  createdAt: '2026-01-01T00:00:00.000Z',
});
const cand = (id: string, groupId: string | null = null) => ({
  id,
  company: `Co ${id}`,
  contactEmail: `${id}@x.test`,
  contactName: `Name ${id}`,
  status: 'active',
  stepCount: 3,
  groupId,
});
const group = {
  id: 'g1',
  name: 'Q3 fintech',
  revision: 4,
  sequenceIds: ['a', 'b'],
  createdAt: '',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  h.groups = { data: { groups: [] }, isSuccess: true, isError: false };
  h.candidatesError = false;
});

it('replaces member rows with one group row and is not blank when only groups', () => {
  h.sequences = [seq('a'), seq('b')];
  h.groups = { data: { groups: [group] }, isSuccess: true, isError: false };
  wrap(<SequencesPage />);
  expect(screen.getByTestId('link-group-g1').getAttribute('href')).toBe(
    '/sequences/groups/g1',
  );
  expect(screen.queryByTestId('link-sequence-a')).toBeNull();
  expect(screen.queryByTestId('state-empty')).toBeNull();
});

it('shows the cohort name instead of generic child sequence rows', () => {
  h.sequences = [seq('a'), seq('b')];
  h.groups = {
    data: {
      groups: [{ ...group, name: 'Shopify pilot', reportType: 'cohort' }],
    },
    isSuccess: true,
    isError: false,
  };
  wrap(<SequencesPage />);
  expect(screen.getByTestId('link-group-g1').textContent).toContain(
    'Shopify pilot',
  );
  expect(screen.getByTestId('link-group-g1').textContent).toContain('cohort');
  expect(screen.queryByTestId('link-sequence-a')).toBeNull();
  expect(screen.queryByTestId('link-sequence-b')).toBeNull();
});

it('shows member rows and an error when groups fail to load', () => {
  h.sequences = [seq('a')];
  h.groups = {
    data: undefined,
    isSuccess: false,
    isError: true,
    error: { message: 'down' },
    refetch: vi.fn(),
  };
  wrap(<SequencesPage />);
  expect(screen.getByTestId('state-groups-error').textContent).toContain(
    'down',
  );
  expect(screen.getByTestId('link-sequence-a')).toBeTruthy();
});

it('requires two sequences, disables grouped elsewhere, and creates', () => {
  h.candidates = [cand('a'), cand('b'), cand('c', 'other')];
  wrap(<SequenceGroupPicker onDone={vi.fn()} onCancel={vi.fn()} />);
  expect(
    (screen.getByTestId('checkbox-candidate-c') as HTMLInputElement).disabled,
  ).toBe(true);
  fireEvent.change(screen.getByTestId('input-group-name'), {
    target: { value: 'Pilot' },
  });
  fireEvent.click(screen.getByTestId('checkbox-candidate-a'));
  fireEvent.click(screen.getByTestId('button-save-group'));
  expect(h.create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('button-select-visible'));
  fireEvent.click(screen.getByTestId('button-save-group'));
  expect(h.create.mock.calls[0][0]).toEqual({
    data: { name: 'Pilot', sequenceIds: ['a', 'b'] },
  });
});

it('edits with snapshot revision and keeps edits on 409 conflict', () => {
  h.candidates = [cand('a', 'g1'), cand('b', 'g1'), cand('c')];
  wrap(
    <SequenceGroupPicker group={group} onDone={vi.fn()} onCancel={vi.fn()} />,
  );
  fireEvent.change(screen.getByTestId('input-group-name'), {
    target: { value: 'Renamed' },
  });
  fireEvent.click(screen.getByTestId('checkbox-candidate-c'));
  fireEvent.click(screen.getByTestId('button-save-group'));
  expect(h.update.mock.calls[0][0]).toEqual({
    id: 'g1',
    data: { revision: 4, name: 'Renamed', sequenceIds: ['a', 'b', 'c'] },
  });
  act(() =>
    h.update.mock.calls[0][1].onError({
      status: 409,
      data: { error: 'Stale revision.' },
    }),
  );
  expect(screen.getByRole('alert').textContent).toContain('reload');
  expect(
    (screen.getByTestId('input-group-name') as HTMLInputElement).value,
  ).toBe('Renamed');
  expect(h.update).toHaveBeenCalledTimes(1);
});

it('refreshing a group never overwrites the open edit revision or name', () => {
  h.candidates = [cand('a', 'g1'), cand('b', 'g1')];
  const view = wrap(
    <SequenceGroupPicker group={group} onDone={vi.fn()} onCancel={vi.fn()} />,
  );
  fireEvent.change(screen.getByTestId('input-group-name'), {
    target: { value: 'My edits' },
  });
  view.rerender(
    <QueryClientProvider client={new QueryClient()}>
      <SequenceGroupPicker
        group={{ ...group, revision: 5, name: 'Elsewhere' }}
        onDone={vi.fn()}
        onCancel={vi.fn()}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByTestId('button-save-group'));
  expect(h.update.mock.calls[0][0].data).toMatchObject({
    revision: 4,
    name: 'My edits',
  });
});

it('candidate loading failures block saves rather than submitting stale selections', () => {
  h.candidates = [cand('a'), cand('b')];
  h.candidatesError = true;
  wrap(
    <SequenceGroupPicker group={group} onDone={vi.fn()} onCancel={vi.fn()} />,
  );
  expect(screen.getByTestId('state-candidates-error').textContent).toContain(
    'Candidate lookup failed',
  );
  expect(
    (screen.getByTestId('button-save-group') as HTMLButtonElement).disabled,
  ).toBe(true);
});

const metrics = {
  assigned: 2,
  sent: 2,
  replies: 1,
  messagesWithClicks: 1,
  pixelLoads: 0,
  messagesWithPixelLoads: 0,
};
const detail = {
  group,
  total: metrics,
  statusCounts: { active: 1, replied: 1 },
  steps: [{ step: 1, metrics }],
  leads: [
    {
      id: 'e1',
      sequenceId: 'a',
      contactName: 'Lead One',
      contactEmail: 'one@example.invalid',
      status: 'replied',
      nextStep: 1,
      stepCount: 3,
      nextAt: '2027-01-01T00:00:00Z',
      total: { ...metrics, assigned: 1 },
    },
  ],
};
it('group detail renders combined signals, lead progress and original sequence links', () => {
  h.detail = { data: detail, isError: false, isLoading: false };
  wrap(<SequenceGroupPage />);
  expect(screen.getByTestId('text-group-name').textContent).toBe(group.name);
  expect(screen.getByTestId('group-totals').textContent).toContain(
    'not people reading',
  );
  expect(screen.getByTestId('row-group-lead-e1').textContent).toContain(
    'replied',
  );
  expect(
    screen.getByTestId('link-manage-sequence-a').getAttribute('href'),
  ).toBe('/sequences/a');
  expect(screen.getByTestId('link-group-member-a').getAttribute('href')).toBe(
    '/sequences/a',
  );
});
it('cohort detail shows sending controls without offering membership edits', () => {
  h.detail = {
    data: {
      ...detail,
      group: { ...group, name: 'Shopify pilot', reportType: 'cohort' },
    },
    isError: false,
    isLoading: false,
  };
  wrap(<SequenceGroupPage />);
  expect(screen.getByTestId('text-group-name').textContent).toBe(
    'Shopify pilot',
  );
  expect(screen.getByTestId('group-totals')).toBeTruthy();
  expect(screen.queryByTestId('button-edit-group')).toBeNull();
  expect(screen.getByTestId('sequence-sending-controls')).toBeTruthy();
  expect(screen.getByText(/Automatically includes the approved/)).toBeTruthy();
  expect(
    screen.getByTestId('link-manage-sequence-a').getAttribute('href'),
  ).toBe('/sequences/a');
  expect(screen.getByTestId('button-start-cohort')).toBeTruthy();
  expect(screen.getByTestId('button-stop-cohort')).toBeTruthy();
  expect(screen.getByTestId('link-group-member-a').getAttribute('href')).toBe(
    '/sequences/a',
  );
});
it('cohort start waits for confirmation and warns that scheduled emails may send', () => {
  h.detail = {
    data: {
      ...detail,
      group: { ...group, name: 'Shopify pilot', reportType: 'cohort' },
      statusCounts: { paused: 64, active: 6 },
    },
    isError: false,
    isLoading: false,
  };
  wrap(<SequenceGroupPage />);
  fireEvent.click(screen.getByTestId('button-start-cohort'));
  expect(screen.getByText(/Due emails may be sent automatically/)).toBeTruthy();
  expect(h.control).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('button-confirm-sequence-control'));
  expect(h.control).toHaveBeenCalledWith(
    { id: group.id, data: { action: 'start' } },
    expect.objectContaining({ onSuccess: expect.any(Function) }),
  );
});
it('cohort stop requires confirmation and warns that an in-flight send may finish', () => {
  h.detail = {
    data: {
      ...detail,
      group: { ...group, name: 'Shopify pilot', reportType: 'cohort' },
      statusCounts: { active: 6, processing: 1 },
    },
    isError: false,
    isLoading: false,
  };
  wrap(<SequenceGroupPage />);
  fireEvent.click(screen.getByTestId('button-stop-cohort'));
  expect(screen.getByText(/Processing sends cannot be recalled/)).toBeTruthy();
  expect(h.control).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('button-confirm-sequence-control'));
  expect(h.control).toHaveBeenCalledWith(
    { id: group.id, data: { action: 'stop' } },
    expect.objectContaining({ onSuccess: expect.any(Function) }),
  );
});
it('reporting-group start requires confirmation and sends the reviewed revision', () => {
  h.detail = {
    data: {
      ...detail,
      group: { ...group, reportType: 'group' },
      statusCounts: { paused: 221, active: 33 },
    },
    isError: false,
    isLoading: false,
  };
  wrap(<SequenceGroupPage />);
  expect(screen.getByTestId('button-start-group')).toBeTruthy();
  expect(screen.getByTestId('button-stop-group')).toBeTruthy();
  fireEvent.click(screen.getByTestId('button-start-group'));
  expect(screen.getByText(/Due emails may be sent automatically/)).toBeTruthy();
  expect(h.control).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('button-confirm-sequence-control'));
  expect(h.control).toHaveBeenCalledWith(
    { id: group.id, data: { action: 'start', revision: group.revision } },
    expect.objectContaining({ onSuccess: expect.any(Function) }),
  );
});
it('reporting-group stop requires confirmation and preserves in-flight sends', () => {
  h.detail = {
    data: {
      ...detail,
      group: { ...group, reportType: 'group' },
      statusCounts: { active: 33, processing: 1 },
    },
    isError: false,
    isLoading: false,
  };
  wrap(<SequenceGroupPage />);
  fireEvent.click(screen.getByTestId('button-stop-group'));
  expect(
    screen.getByText(/already being submitted to Gmail may still send/),
  ).toBeTruthy();
  expect(h.control).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('button-confirm-sequence-control'));
  expect(h.control).toHaveBeenCalledWith(
    { id: group.id, data: { action: 'stop', revision: group.revision } },
    expect.objectContaining({ onSuccess: expect.any(Function) }),
  );
});
it('background refresh failures preserve edits and show the last known results', () => {
  h.detail = { data: detail, isError: false, isLoading: false };
  h.candidates = [cand('a', 'g1'), cand('b', 'g1')];
  const view = wrap(<SequenceGroupPage />);
  fireEvent.click(screen.getByTestId('button-edit-group'));
  fireEvent.change(screen.getByTestId('input-group-name'), {
    target: { value: 'Unsaved name' },
  });
  h.detail = {
    data: detail,
    isError: true,
    isLoading: false,
    error: new Error('Offline'),
    refetch: vi.fn(),
  };
  view.rerender(
    <QueryClientProvider client={new QueryClient()}>
      <SequenceGroupPage />
    </QueryClientProvider>,
  );
  expect(screen.getByRole('alert').textContent).toContain('last saved results');
  expect(
    (screen.getByTestId('input-group-name') as HTMLInputElement).value,
  ).toBe('Unsaved name');
});
