import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  SalesforceLeadPicker,
  SalesforceSequencePicker,
} from '@/components/salesforce-sequence-picker';

const h = vi.hoisted(() => ({
  userId: 'owner-a',
  admin: true,
  published: true,
  accessPending: false,
  accessError: false,
  fetching: false,
  pending: false,
  failed: false,
  mutationPending: false,
  organizationId: 'org-a',
  nextAfter: null as string | null,
  rows: [] as Array<{
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    company: string;
    disabledReason: string | null;
  }>,
  mutate: vi.fn(),
  reset: vi.fn(),
  invalidate: vi.fn(),
  accessRetry: vi.fn(),
  retry: vi.fn(),
  query: vi.fn(),
  access: vi.fn(),
}));
vi.mock('@clerk/react', () => ({
  useUser: () => ({ user: { id: h.userId } }),
}));
vi.mock('@/lib/tracking-origin', async (orig) => ({
  ...(await orig<object>()),
  validTrackingOrigin: () => h.published,
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: h.invalidate }),
}));
vi.mock('@workspace/api-client-react', async (orig) => ({
  ...(await orig<object>()),
  useGetSystemAccess: (options: unknown) => {
    h.access(options);
    return {
      data: { isSystemAdmin: h.admin },
      isPending: h.accessPending,
      isError: h.accessError,
      refetch: h.accessRetry,
    };
  },
  useListSalesforceLeads: (page: unknown, options: unknown) => {
    h.query(page, options);
    return {
      data: {
        organizationId: h.organizationId,
        leads: h.rows,
        nextAfter: h.nextAfter,
      },
      isPending: h.pending,
      isFetching: h.fetching,
      isError: h.failed,
      error: new Error('Salesforce unavailable'),
      refetch: h.retry,
    };
  },
  useEnrollSalesforceLeads: () => ({
    mutate: h.mutate,
    reset: h.reset,
    isPending: h.mutationPending,
    isError: false,
  }),
  usePreviewSalesforceSequence: () => ({
    mutate: vi.fn(),
    reset: vi.fn(),
    isPending: false,
    isError: false,
  }),
}));
const lead = (n: number, reason: string | null = null) => ({
  id: `lead-${n}`,
  firstName: 'Lead',
  lastName: String(n),
  email: `lead-${n}@example.invalid`,
  company: 'Fixture',
  disabledReason: reason,
});
const pick = (n = 1) =>
  fireEvent.click(
    screen.getByRole('checkbox', { name: `Select lead-${n}@example.invalid` }),
  );
const confirm = () =>
  fireEvent.click(screen.getByRole('checkbox', { name: /I have permission/ }));
const submit = () =>
  screen.getByRole('button', {
    name: 'Import and enroll selected leads',
  }) as HTMLButtonElement;
beforeEach(() => {
  Object.assign(h, {
    userId: 'owner-a',
    admin: true,
    published: true,
    accessPending: false,
    accessError: false,
    fetching: false,
    pending: false,
    failed: false,
    mutationPending: false,
    organizationId: 'org-a',
    nextAfter: null,
    rows: [lead(1)],
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it('requires selection and explicit consent and sends only IDs, organization and sequence', () => {
  render(<SalesforceLeadPicker sequenceId="sequence-a" />);
  expect(submit().disabled).toBe(true);
  pick();
  expect(submit().disabled).toBe(true);
  confirm();
  fireEvent.click(submit());
  expect(h.mutate).toHaveBeenCalledWith(
    {
      data: {
        sequenceId: 'sequence-a',
        organizationId: 'org-a',
        leadIds: ['lead-1'],
        permissionConfirmed: true,
      },
    },
    expect.any(Object),
  );
  expect(screen.getByText(/visible to all signed-in/)).toBeTruthy();
});
const selectPage = () =>
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Select all eligible leads on this page',
    }),
  );
it('selects all eligible page leads without submitting or retaining prior consent', () => {
  h.rows = [lead(1), lead(2), lead(3, 'Opted out')];
  render(<SalesforceLeadPicker sequenceId="s" />);
  pick();
  confirm();
  selectPage();
  expect(submit().disabled).toBe(true);
  expect(screen.getByText(/2\/50 Salesforce leads selected/)).toBeTruthy();
  expect(h.mutate).not.toHaveBeenCalled();
  confirm();
  fireEvent.click(submit());
  expect(h.mutate.mock.lastCall?.[0].data.leadIds).toEqual([
    'lead-1',
    'lead-2',
  ]);
});
it('preserves selections across pages and caps select all at the batch limit', () => {
  h.rows = Array.from({ length: 25 }, (_, i) => lead(i + 1));
  h.nextAfter = 'page-2';
  const view = render(<SalesforceLeadPicker sequenceId="s" />);
  selectPage();
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  h.rows = Array.from({ length: 26 }, (_, i) => lead(i + 26));
  view.rerender(<SalesforceLeadPicker sequenceId="s" />);
  selectPage();
  expect(screen.getByText(/50\/50 Salesforce leads selected/)).toBeTruthy();
  expect(
    (
      screen.getByRole('checkbox', {
        name: 'Select lead-51@example.invalid',
      }) as HTMLInputElement
    ).checked,
  ).toBe(false);
  confirm();
  fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
  expect(screen.getByText(/0\/50 Salesforce leads selected/)).toBeTruthy();
  expect(submit().disabled).toBe(true);
});
it('blocks bulk selection while results refresh or enrollment is pending', () => {
  h.fetching = true;
  const view = render(<SalesforceLeadPicker sequenceId="s" />);
  selectPage();
  expect(screen.getByText(/0\/50 Salesforce leads selected/)).toBeTruthy();
  h.fetching = false;
  h.mutationPending = true;
  view.rerender(<SalesforceLeadPicker sequenceId="s" />);
  selectPage();
  expect(screen.getByText(/0\/50 Salesforce leads selected/)).toBeTruthy();
});
it('never queries Salesforce when administrator access is denied, pending or failed', () => {
  h.admin = false;
  const view = render(<SalesforceLeadPicker sequenceId="s" />);
  for (const state of [
    { admin: false },
    { admin: true, accessPending: true },
    { accessPending: false, accessError: true },
  ]) {
    Object.assign(h, state);
    view.rerender(<SalesforceLeadPicker sequenceId="s" />);
    expect(h.query.mock.lastCall?.[1].query.enabled).toBe(false);
    expect(screen.queryByTestId('salesforce-lead-picker')).toBeNull();
  }
  fireEvent.click(
    screen.getByRole('button', { name: 'Retry administrator check' }),
  );
  expect(h.accessRetry).toHaveBeenCalled();
});
it('explains the Preview restriction before submission without blocking search or copy previews', () => {
  h.published = false;
  render(<SalesforceLeadPicker sequenceId="s" />);
  pick();
  confirm();
  expect(submit().disabled).toBe(true);
  expect(submit().getAttribute('aria-describedby')).toBe(
    'salesforce-enrollment-preview',
  );
  expect(screen.getByText(/Not enrolled: automatic enrollment/)).toBeTruthy();
  expect(
    screen
      .getByRole('link', { name: 'Open published Glyph sequences' })
      .getAttribute('href'),
  ).toBe('https://glyph.rocks/sequences');
  expect(
    (
      screen.getByRole('textbox', {
        name: 'Search Salesforce leads',
      }) as HTMLInputElement
    ).disabled,
  ).toBe(false);
  fireEvent.submit(submit().closest('form')!);
  expect(h.mutate).not.toHaveBeenCalled();
});
it('disables opted-out and invalid leads with their reasons', () => {
  h.rows = [
    lead(1, 'Lead has opted out of email.'),
    lead(2, 'No usable email.'),
  ];
  render(<SalesforceLeadPicker sequenceId="s" />);
  expect(
    (
      screen.getByRole('checkbox', {
        name: /Select lead-1/,
      }) as HTMLInputElement
    ).disabled,
  ).toBe(true);
  expect(screen.getByText('Lead has opted out of email.')).toBeTruthy();
});
it('paginates while preserving selection, but clears selection when searching', () => {
  h.nextAfter = 'cursor-a';
  const view = render(<SalesforceLeadPicker sequenceId="s" />);
  pick();
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  expect(h.query.mock.lastCall?.[0]).toEqual({ search: '', after: 'cursor-a' });
  h.rows = [lead(2)];
  h.nextAfter = null;
  view.rerender(<SalesforceLeadPicker sequenceId="s" />);
  pick(2);
  expect(
    screen.getByText(
      '2/50 Salesforce leads selected for this enrollment batch',
    ),
  ).toBeTruthy();
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Search Salesforce leads' }),
    { target: { value: 'Acme' } },
  );
  fireEvent.click(screen.getByRole('button', { name: 'Search Salesforce' }));
  expect(h.query.mock.lastCall?.[0]).toEqual({ search: 'Acme' });
  expect(
    screen.getByText(
      '0/50 Salesforce leads selected for this enrollment batch',
    ),
  ).toBeTruthy();
});
it('resets confirmation when the selection changes', () => {
  h.rows = [lead(1), lead(2)];
  render(<SalesforceLeadPicker sequenceId="s" />);
  pick();
  confirm();
  expect(submit().disabled).toBe(false);
  pick(2);
  expect(submit().disabled).toBe(true);
});
it('resets selection for sequence, user and Salesforce organization changes', () => {
  const view = render(<SalesforceLeadPicker sequenceId="s" />);
  for (const change of [
    () => {
      h.organizationId = 'org-b';
    },
    () => {
      h.organizationId = 'org-a';
    },
    () => {
      h.userId = 'owner-b';
    },
  ]) {
    pick();
    confirm();
    change();
    view.rerender(<SalesforceLeadPicker sequenceId="s" />);
    expect(submit().disabled).toBe(true);
    expect(
      screen.getByText(
        '0/50 Salesforce leads selected for this enrollment batch',
      ),
    ).toBeTruthy();
  }
  pick();
  confirm();
  view.rerender(<SalesforceLeadPicker sequenceId="other-sequence" />);
  expect(submit().disabled).toBe(true);
});
it('fails closed on a search error or refresh, even with selected and confirmed leads', () => {
  const view = render(<SalesforceLeadPicker sequenceId="s" />);
  pick();
  confirm();
  h.fetching = true;
  view.rerender(<SalesforceLeadPicker sequenceId="s" />);
  expect(submit().disabled).toBe(true);
  h.fetching = false;
  h.failed = true;
  view.rerender(<SalesforceLeadPicker sequenceId="s" />);
  expect(submit().disabled).toBe(true);
  fireEvent.click(
    screen.getByRole('button', { name: 'Retry Salesforce search' }),
  );
  expect(h.retry).toHaveBeenCalled();
  expect(h.mutate).not.toHaveBeenCalled();
});
it('enforces the 50-lead selection bound', () => {
  h.rows = Array.from({ length: 51 }, (_, i) => lead(i + 1));
  render(<SalesforceLeadPicker sequenceId="s" />);
  for (let n = 1; n <= 50; n++) pick(n);
  expect(
    (
      screen.getByRole('checkbox', {
        name: 'Select lead-51@example.invalid',
      }) as HTMLInputElement
    ).disabled,
  ).toBe(true);
  expect(
    screen.getByText(
      '50/50 Salesforce leads selected for this enrollment batch',
    ),
  ).toBeTruthy();
});
it('clears selection after success and refreshes contacts and sequence history', () => {
  render(<SalesforceLeadPicker sequenceId="s" />);
  pick();
  confirm();
  fireEvent.click(submit());
  act(() => {
    h.mutate.mock.lastCall?.[1].onSuccess({
      imported: 1,
      enrolled: 1,
      skipped: 0,
    });
  });
  expect(h.invalidate).toHaveBeenCalledTimes(3);
  expect(
    screen.getByText(
      '0/50 Salesforce leads selected for this enrollment batch',
    ),
  ).toBeTruthy();
});
it('distinguishes full-directory search and paginated results from the enrollment batch limit', () => {
  h.nextAfter = 'more-leads';
  render(<SalesforceLeadPicker sequenceId="s" />);
  const search = screen.getByRole('textbox', {
    name: 'Search Salesforce leads',
  });
  expect(search.getAttribute('aria-describedby')).toBe(
    'salesforce-search-scope',
  );
  expect(screen.getByText(/Search all unconverted Leads/)).toBeTruthy();
  expect(screen.getByText(/Showing 1 leads on this page/)).toBeTruthy();
  expect(
    screen.getByText(/More results are available on the next page/),
  ).toBeTruthy();
  expect(
    screen.getByText(/50-lead limit applies to enrollment only, not search/),
  ).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Next page' })).toBeTruthy();
});
it('keeps typed search text and focus inside the nested sequence disclosure during refreshes', () => {
  const content = () => (
    <details open>
      <summary>Add contacts or leads</summary>
      <SalesforceSequencePicker sequenceId="s" />
    </details>
  );
  const view = render(content());
  const disclosure = view.container.querySelectorAll('details')[1];
  act(() => {
    disclosure.open = true;
    fireEvent(disclosure, new Event('toggle'));
  });
  const input = screen.getByRole('textbox', {
    name: 'Search Salesforce leads',
  }) as HTMLInputElement;
  act(() => input.focus());
  let value = '';
  for (const character of 'Example company') {
    value += character;
    fireEvent.input(input, { target: { value } });
    expect(input.value).toBe(value);
    expect(document.activeElement).toBe(input);
  }
  h.fetching = true;
  view.rerender(content());
  fireEvent.input(input, { target: { value: 'Example compan' } });
  expect(input.value).toBe('Example compan');
  expect(input.disabled).toBe(false);
  expect(document.activeElement).toBe(input);
  h.fetching = false;
  view.rerender(content());
  fireEvent.submit(input.closest('form')!);
  expect(h.query.mock.lastCall?.[0]).toEqual({ search: 'Example compan' });
  expect(input.value).toBe('Example compan');
});
it('returns focus from the clicked Search button so typing works during the request', () => {
  const view = render(<SalesforceLeadPicker sequenceId="s" />);
  const input = screen.getByRole('textbox', {
    name: 'Search Salesforce leads',
  }) as HTMLInputElement;
  const button = screen.getByRole('button', {
    name: 'Search Salesforce',
  }) as HTMLButtonElement;
  fireEvent.input(input, { target: { value: 'qz9' } });
  act(() => button.focus());
  expect(document.activeElement).toBe(button);
  fireEvent.click(button);
  expect(document.activeElement).toBe(input);
  h.fetching = true;
  view.rerender(<SalesforceLeadPicker sequenceId="s" />);
  expect(button.disabled).toBe(true);
  expect(input.disabled).toBe(false);
  expect(document.activeElement).toBe(input);
  fireEvent.input(input, { target: { value: 'qz9xy' } });
  expect(input.value).toBe('qz9xy');
  expect(h.query.mock.lastCall?.[0]).toEqual({ search: 'qz9' });
  h.fetching = false;
  view.rerender(<SalesforceLeadPicker sequenceId="s" />);
  fireEvent.submit(input.closest('form')!);
  expect(h.query.mock.lastCall?.[0]).toEqual({ search: 'qz9xy' });
});
