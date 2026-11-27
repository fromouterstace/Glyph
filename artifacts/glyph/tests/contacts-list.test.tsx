import {
  cleanup,
  fireEvent,
  render,
  screen,
  act,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ContactPage } from '@workspace/api-client-react';

const h = vi.hoisted(() => ({
  data: undefined as ContactPage | undefined,
  calls: vi.fn(),
  enrollment: vi.fn(),
}));
vi.mock('@workspace/api-client-react', async (orig) => ({
  ...(await orig<object>()),
  useListContacts: (params: unknown) => {
    h.calls(params);
    return {
      data: h.data,
      isLoading: false,
      isError: false,
      isFetching: false,
      error: null,
      refetch: vi.fn(),
    };
  },
}));
vi.mock('@/components/contact-enroll-bar', () => ({
  ContactEnrollBar: (props: unknown) => {
    h.enrollment(props);
    return null;
  },
}));
vi.mock('@/components/label-import', () => ({
  LabelImportPanel: () => null,
}));
import ContactsPage, { ContactsDirectory } from '../src/pages/contacts';

const makePage = (total = 1): ContactPage => ({
  total,
  limit: 50,
  offset: 0,
  contacts: [
    {
      id: 'contact-1',
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@example.test',
      emailSuffix: 'example.test',
      createdAt: '2026-01-01T00:00:00.000Z',
      lastCommunicationAt: null,
      daysSinceLastCommunication: null,
    },
  ],
});

beforeEach(() => {
  h.data = makePage();
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
it('shared contacts remain visible but cannot be selected for enrollment', () => {
  const data = makePage();
  data.contacts[0].canEdit = false;
  h.data = data;
  render(<ContactsDirectory />);
  const checkbox = screen.getByRole('checkbox') as HTMLInputElement;
  expect(checkbox.disabled).toBe(true);
  expect(screen.getByText(/Shared · view only/)).toBeTruthy();
});

it('offers lead/contact selection inside a sequence and preserves it while paging', () => {
  h.data = makePage(101);
  render(<ContactsDirectory sequenceId="sequence-1" />);
  expect(screen.queryByRole('heading', { name: 'Contacts' })).toBeNull();
  fireEvent.click(
    screen.getByRole('checkbox', { name: 'Select Ada Lovelace' }),
  );
  fireEvent.click(screen.getByTestId('button-contacts-next'));
  expect(h.enrollment).toHaveBeenLastCalledWith(
    expect.objectContaining({
      selected: ['contact-1'],
      targetSequenceId: 'sequence-1',
    }),
  );
});

it('shows last-touch information and offers all supported sort modes', () => {
  render(<ContactsPage />);
  expect(screen.getByText('No stored correspondence')).toBeTruthy();
  const sort = screen.getByTestId('select-contacts-sort') as HTMLSelectElement;
  expect(sort.value).toBe('name');
  expect(Array.from(sort.options).map((option) => option.value)).toEqual([
    'name',
    'recent',
    'days',
  ]);
});

it('changes sort mode through the owner-scoped list query and resets pagination', () => {
  h.data = makePage(101);
  render(<ContactsPage />);
  fireEvent.click(screen.getByTestId('button-contacts-next'));
  expect(h.calls).toHaveBeenLastCalledWith({ offset: 50 });
  fireEvent.change(screen.getByTestId('select-contacts-sort'), {
    target: { value: 'recent' },
  });
  expect(h.calls).toHaveBeenLastCalledWith({ offset: 0, sort: 'recent' });
  fireEvent.change(screen.getByTestId('select-contacts-sort'), {
    target: { value: 'days' },
  });
  expect(h.calls).toHaveBeenLastCalledWith({ offset: 0, sort: 'days' });
});

it('searches contact names and domains and resets pagination', () => {
  vi.useFakeTimers();
  h.data = makePage(101);
  render(<ContactsPage />);
  fireEvent.click(screen.getByTestId('button-contacts-next'));
  fireEvent.change(screen.getByTestId('input-contact-search'), {
    target: { value: 'example.test' },
  });
  act(() => vi.advanceTimersByTime(300));
  expect(h.calls).toHaveBeenLastCalledWith({
    offset: 0,
    search: 'example.test',
  });
});
