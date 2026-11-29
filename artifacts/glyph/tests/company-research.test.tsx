import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CompanyResearch } from '@workspace/api-client-react';

type Opts = {
  mutation: { onSuccess: () => void; onError: (e: unknown) => void };
};
const h = vi.hoisted(() => ({
  q: {} as Record<string, unknown>,
  qopts: null as null | { query: { refetchInterval?: number } },
  req: vi.fn(),
  mon: vi.fn(),
  reqOpts: null as unknown as Opts,
}));
vi.mock('@workspace/api-client-react', async (orig) => ({
  ...(await orig<object>()),
  useGetCompanyResearch: (_d: string, o: typeof h.qopts) => (
    (h.qopts = o),
    h.q
  ),
  useRequestCompanyResearch: (o: Opts) => (
    (h.reqOpts = o),
    { mutate: h.req, isPending: false }
  ),
  useUpdateCompanyMonitoring: () => ({ mutate: h.mon, isPending: false }),
}));
import {
  CompanyResearchPanel,
  safeHref,
} from '../src/components/company-research';

const sig = {
  category: 'hiring' as const,
  summary: 'Hiring two motion designers',
  confidence: 'high' as const,
  sourceUrl: 'https://harbor.example/careers',
  sourceTitle: 'Careers',
  quote: 'We are growing our studio',
  observedAt: '2025-03-02T10:00:00Z',
};
const base: CompanyResearch = {
  canEdit: true,
  enabled: false,
  status: 'completed',
  updatedAt: '2025-03-02T10:00:00Z',
  error: null,
  signals: [sig],
  history: [],
  notice: 'Public sources only.',
};
const qc = new QueryClient();
const ui = (locked = false) => (
  <QueryClientProvider client={qc}>
    <CompanyResearchPanel domain="harbor.example" accountLocked={locked} />
  </QueryClientProvider>
);
const set = (d: Partial<CompanyResearch> | null, extra = {}) => {
  h.q = {
    data: d ? { ...base, ...d } : undefined,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    ...extra,
  };
};
afterEach(() => {
  cleanup();
  h.req.mockClear();
  h.mon.mockClear();
});

describe('research panel', () => {
  it('requires confirmation, sends consent, invalidates, shows API errors', () => {
    set({});
    const inv = vi.spyOn(qc, 'invalidateQueries');
    render(ui());
    expect(h.qopts!.query.refetchInterval).toBe(5000);
    fireEvent.click(screen.getByTestId('button-request-research'));
    expect(h.req).not.toHaveBeenCalled();
    expect(screen.getByTestId('confirm-research').textContent).toContain(
      'Firecrawl',
    );
    fireEvent.click(screen.getByTestId('button-confirm-research'));
    expect(h.req).toHaveBeenCalledWith({
      domain: 'harbor.example',
      data: { confirmed: true },
    });
    act(() =>
      h.reqOpts.mutation.onError({
        status: 429,
        data: { error: 'Too many requests' },
      }),
    );
    expect(screen.getByTestId('text-research-action-error').textContent).toBe(
      'Too many requests',
    );
    act(() => h.reqOpts.mutation.onSuccess());
    expect(inv).toHaveBeenCalled();
  });
});

describe('research panel', () => {
  it('is read-only for non-owners and locked accounts, and while running', () => {
    set({ canEdit: false });
    const { rerender } = render(ui());
    expect(screen.getByTestId('button-request-research')).toHaveProperty(
      'disabled',
      true,
    );
    expect(screen.queryByTestId('button-enable-monitoring')).toBeNull();
    set({});
    rerender(ui(true));
    expect(screen.getByTestId('button-request-research')).toHaveProperty(
      'disabled',
      true,
    );
    set({ status: 'running' });
    rerender(ui());
    expect(screen.getByTestId('button-request-research')).toHaveProperty(
      'disabled',
      true,
    );
  });
});

describe('research panel', () => {
  it('confirms enabling monitoring and disables directly', () => {
    set({});
    const { rerender } = render(ui());
    fireEvent.click(screen.getByTestId('button-enable-monitoring'));
    expect(h.mon).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('button-confirm-research'));
    expect(h.mon).toHaveBeenCalledWith({
      domain: 'harbor.example',
      data: { enabled: true },
    });
    set({ enabled: true });
    rerender(ui());
    fireEvent.click(screen.getByTestId('button-disable-monitoring'));
    expect(h.mon).toHaveBeenLastCalledWith({
      domain: 'harbor.example',
      data: { enabled: false },
    });
  });
});

describe('research panel', () => {
  it('renders safe evidence links, history, failures and polled freshness', () => {
    set({
      history: [
        {
          completedAt: '2025-02-01T00:00:00Z',
          signals: [{ ...sig, sourceUrl: 'javascript:alert(1)' }],
        },
      ],
    });
    const { rerender } = render(ui());
    const a = screen.getByTestId('link-source-0');
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    fireEvent.click(screen.getByTestId('button-toggle-history'));
    expect(screen.getByTestId('history-0')).toBeTruthy();
    expect(screen.queryByTestId('link-source-h0-0')).toBeNull();
    set({
      status: 'failed',
      error: 'Source fetch failed',
      signals: [],
      updatedAt: null,
    });
    rerender(ui());
    expect(screen.getByTestId('text-research-failed').textContent).toBe(
      'Source fetch failed',
    );
    expect(screen.getByTestId('research-empty')).toBeTruthy();
    expect(screen.getByTestId('text-research-checked').textContent).toContain(
      'never',
    );
    set(null, {
      isError: true,
      error: { status: 403, data: { error: 'Forbidden' } },
    });
    rerender(ui());
    expect(screen.getByTestId('research-error').textContent).toContain(
      'Forbidden',
    );
  });
});

describe('safeHref', () => {
  it('allows https only without credentials', () => {
    expect(safeHref('https://harbor.example/a')).toBe(
      'https://harbor.example/a',
    );
    expect(safeHref('http://harbor.example/a')).toBeNull();
    expect(safeHref('https://u:p@harbor.example/')).toBeNull();
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref('not a url')).toBeNull();
  });
});
