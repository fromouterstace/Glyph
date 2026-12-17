import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CompanyPage } from '@workspace/api-client-react';

const h = vi.hoisted(() => ({
  data: undefined as CompanyPage | undefined,
  state: 'ready',
  fetching: false,
  calls: vi.fn(),
  retry: vi.fn(),
  archiveMutate: vi.fn(),
  archiveOpts: null as {
    mutation?: {
      onSuccess?: (result: { archivedCount: number; before: string }) => void;
    };
  } | null,
}));
vi.mock('@workspace/api-client-react', async (orig) => ({
  ...(await orig<object>()),
  useListCompanies: (params: unknown) => {
    h.calls(params);
    return {
      data: h.data,
      isLoading: h.state === 'loading',
      isError: h.state === 'error',
      isFetching: h.fetching,
      error: new Error('Company request failed'),
      refetch: h.retry,
    };
  },
  useArchiveCompaniesBefore: (opts?: NonNullable<typeof h.archiveOpts>) => {
    h.archiveOpts = opts ?? null;
    return { mutate: h.archiveMutate, isPending: false };
  },
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/lib/glyph', async (orig) => ({
  ...(await orig<object>()),
  useSession: () => ({ isSignedIn: true }),
  usePoll: () => 10000,
}));
import CompaniesPage from '../src/pages/companies';

function renderCompanies() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <CompaniesPage />
    </QueryClientProvider>,
  );
  return {
    ...view,
    rerender: () =>
      view.rerender(
        <QueryClientProvider client={client}>
          <CompaniesPage />
        </QueryClientProvider>,
      ),
  };
}

function page(total = 1): CompanyPage {
  return {
    total,
    limit: 50,
    offset: 0,
    companies: [
      {
        id: 'harbor.example',
        domain: 'harbor.example',
        name: 'Harbor',
        website: 'https://harbor.example',
        websiteSuggested: true,
        socialLinks: [],
        contactCount: 2,
        lastCommunicationAt: null,
        daysSinceLastCommunication: null,
      },
    ],
  };
}
beforeEach(() => {
  h.data = page();
  h.state = 'ready';
  h.fetching = false;
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('links company identities to their details without inventing a last-contact date', () => {
  renderCompanies();
  expect(
    screen.getByTestId('link-company-harbor.example').getAttribute('href'),
  ).toBe('/companies/harbor.example');
  expect(
    screen.getByTestId('text-company-contacts-harbor.example').textContent,
  ).toContain('2 contacts');
  expect(
    screen.getByTestId('text-company-days-harbor.example').textContent,
  ).toBe('No stored correspondence');
  expect(screen.queryByText('Instagram')).toBeNull();
});

it('shows loading and an explicit retry after request failure', () => {
  h.state = 'loading';
  h.data = undefined;
  const { rerender } = renderCompanies();
  expect(screen.getByTestId('state-loading')).toBeTruthy();
  h.state = 'error';
  rerender();
  fireEvent.click(screen.getByText(/retry/i));
  expect(h.retry).toHaveBeenCalledOnce();
  expect(screen.queryByTestId('link-company-harbor.example')).toBeNull();
});

it('keeps empty data distinct from a failed request', () => {
  h.data = { ...page(), total: 0, companies: [] };
  renderCompanies();
  expect(screen.getByText('No companies yet')).toBeTruthy();
  expect(screen.queryByTestId('button-companies-next')).toBeNull();
});

it('debounces and trims search while resetting the current page', () => {
  vi.useFakeTimers();
  h.data = page(101);
  renderCompanies();
  fireEvent.click(screen.getByTestId('button-companies-next'));
  expect(h.calls).toHaveBeenLastCalledWith({ offset: 50 });
  fireEvent.change(screen.getByTestId('input-company-search'), {
    target: { value: ' Harbor ' },
  });
  act(() => vi.advanceTimersByTime(299));
  expect(h.calls).toHaveBeenLastCalledWith({ offset: 50 });
  act(() => vi.advanceTimersByTime(1));
  expect(h.calls).toHaveBeenLastCalledWith({ offset: 0, search: 'Harbor' });
});

it('sorts the entire company directory and resets pagination when changed', () => {
  h.data = page(101);
  renderCompanies();
  fireEvent.click(screen.getByTestId('button-companies-next'));
  expect(h.calls).toHaveBeenLastCalledWith({ offset: 50 });
  fireEvent.change(screen.getByTestId('select-companies-sort'), {
    target: { value: 'recent' },
  });
  expect(h.calls).toHaveBeenLastCalledWith({ offset: 0, sort: 'recent' });
  fireEvent.change(screen.getByTestId('select-companies-sort'), {
    target: { value: 'days' },
  });
  expect(h.calls).toHaveBeenLastCalledWith({ offset: 0, sort: 'days' });
});

it('distinguishes no search matches and clears the search', () => {
  vi.useFakeTimers();
  const { rerender } = renderCompanies();
  fireEvent.change(screen.getByTestId('input-company-search'), {
    target: { value: 'missing' },
  });
  act(() => vi.advanceTimersByTime(300));
  h.data = { ...page(), total: 0, companies: [] };
  rerender();
  expect(screen.getByText('No matches')).toBeTruthy();
  fireEvent.click(screen.getByTestId('button-clear-company-search'));
  act(() => vi.advanceTimersByTime(300));
  expect(h.calls).toHaveBeenLastCalledWith({ offset: 0 });
});

it('uses page boundaries and disables navigation during a refresh', () => {
  h.data = page(51);
  const { rerender } = renderCompanies();
  expect(
    (screen.getByTestId('button-companies-prev') as HTMLButtonElement).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByTestId('button-companies-next'));
  expect(h.calls).toHaveBeenLastCalledWith({ offset: 50 });
  expect(
    (screen.getByTestId('button-companies-next') as HTMLButtonElement).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByTestId('button-companies-prev'));
  expect(h.calls).toHaveBeenLastCalledWith({ offset: 0 });
  h.fetching = true;
  rerender();
  expect(
    (screen.getByTestId('button-companies-next') as HTMLButtonElement).disabled,
  ).toBe(true);
});

it('submits cutoff-date company archiving and resets pagination on success', () => {
  h.data = page(101);
  renderCompanies();
  fireEvent.click(screen.getByTestId('button-companies-next'));
  expect(h.calls).toHaveBeenLastCalledWith({ offset: 50 });
  fireEvent.click(screen.getByTestId('button-archive-old-companies'));
  fireEvent.change(screen.getByTestId('input-archive-before-date'), {
    target: { value: '2026-12-16' },
  });
  fireEvent.click(screen.getByTestId('button-confirm-archive-old-companies'));
  expect(h.archiveMutate).toHaveBeenCalledWith({
    data: { before: new Date(2026, 11, 16, 0, 0, 0, 0).toISOString() },
  });
  act(() => {
    h.archiveOpts?.mutation?.onSuccess?.({
      archivedCount: 5,
      before: new Date(2026, 11, 16, 0, 0, 0, 0).toISOString(),
    });
  });
  expect(h.calls).toHaveBeenLastCalledWith({ offset: 0 });
});
