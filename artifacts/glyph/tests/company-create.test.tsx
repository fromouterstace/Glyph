import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getListCompaniesQueryKey,
  type Company,
} from '@workspace/api-client-react';

type Opts = {
  mutation: { onSuccess: (c: Company) => void; onError: (e: unknown) => void };
};
const h = vi.hoisted(() => ({
  readOnly: false,
  mutate: vi.fn(),
  opts: null as unknown as Opts,
}));
vi.mock('@workspace/api-client-react', async (orig) => ({
  ...(await orig<object>()),
  useGetSettings: () => ({ data: { readOnly: h.readOnly } }),
  useCreateCompany: (o: Opts) => (
    (h.opts = o),
    { mutate: h.mutate, isPending: false }
  ),
}));
vi.mock('@/lib/glyph', async (orig) => ({
  ...(await orig<object>()),
  useSession: () => ({ isSignedIn: true }),
}));
import {
  CreateCompany,
  normalizeDomain,
} from '../src/components/company-create';

const made: Company = {
  domain: 'harbor.example',
  name: 'Harbor Studio',
  website: '',
  websiteSuggested: false,
  socialLinks: [],
  contactCount: 0,
  lastCommunicationAt: null,
  daysSinceLastCommunication: null,
};
const qc = new QueryClient();
const ui = () => (
  <QueryClientProvider client={qc}>
    <CreateCompany />
  </QueryClientProvider>
);
afterEach(() => {
  cleanup();
  h.mutate.mockClear();
  h.readOnly = false;
});

describe('create company', () => {
  it('validates, submits domain and name, invalidates lists, shows result', () => {
    const inv = vi.spyOn(qc, 'invalidateQueries');
    render(ui());
    fireEvent.click(screen.getByTestId('button-open-create-company'));
    fireEvent.click(screen.getByTestId('button-submit-create-company'));
    expect(h.mutate).not.toHaveBeenCalled();
    expect(screen.getByTestId('text-create-company-error')).toBeTruthy();
    fireEvent.change(screen.getByTestId('input-company-domain'), {
      target: { value: 'https://www.Harbor.example/about' },
    });
    fireEvent.change(screen.getByTestId('input-company-name'), {
      target: { value: ' Harbor Studio ' },
    });
    fireEvent.click(screen.getByTestId('button-submit-create-company'));
    expect(h.mutate).toHaveBeenCalledWith({
      data: { domain: 'harbor.example', name: 'Harbor Studio' },
    });
    act(() => h.opts.mutation.onError({ data: { error: 'Already exists' } }));
    expect(screen.getByTestId('text-create-company-error').textContent).toBe(
      'Already exists',
    );
    act(() => h.opts.mutation.onSuccess(made));
    const pred = inv.mock.calls[0]![0]!.predicate!;
    const key = getListCompaniesQueryKey({ offset: 50, search: 'x' });
    expect(pred({ queryKey: key } as never)).toBe(true);
    expect(
      screen.getByTestId('link-created-company').getAttribute('href'),
    ).toBe('/companies/harbor.example');
    expect(screen.getByTestId('text-company-created').textContent).toContain(
      '0 contacts',
    );
  });

  it('is disabled for read-only accounts', () => {
    h.readOnly = true;
    render(ui());
    expect(screen.getByTestId('button-open-create-company')).toHaveProperty(
      'disabled',
      true,
    );
    expect(normalizeDomain(' WWW.A.example/x ')).toBe('a.example');
  });
});
