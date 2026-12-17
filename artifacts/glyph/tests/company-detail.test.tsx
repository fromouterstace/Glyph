import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import type { Company } from '@workspace/api-client-react';

const h = vi.hoisted(() => ({
  company: null as unknown,
  opts: null as {
    mutation: {
      onError: (error: unknown) => void;
      onSuccess: () => void;
    };
  } | null,
  mutate: vi.fn(),
}));
vi.mock('@workspace/api-client-react', async (orig) => ({
  ...(await orig<object>()),
  useGetSettings: () => ({ data: { readOnly: false } }),
  useGetCompany: () => ({
    data: {
      company: h.company,
      contacts: [],
      totalContacts: 0,
      contactOffset: 0,
      contactLimit: 50,
      salesforceContacts: [],
      totalSalesforceContacts: 0,
    },
    isFetching: false,
  }),
  useUpdateCompany: (o: NonNullable<typeof h.opts>) => (
    (h.opts = o),
    { mutate: h.mutate, isPending: false }
  ),
  useArchiveCompany: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/lib/glyph', async (orig) => ({
  ...(await orig<object>()),
  useSession: () => ({ isLoaded: true, isSignedIn: true }),
  usePoll: () => 10_000,
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
// Research has its own contract tests; keep editor tests independent of Clerk.
vi.mock('@/components/company-research', () => ({
  CompanyResearchPanel: () => null,
}));
import { CompanyLoader } from '../src/pages/company-detail';

const base: Company = {
  id: 'harbor.example',
  domain: 'harbor.example',
  name: 'harbor.example',
  website: 'https://harbor.example',
  websiteSuggested: true,
  socialLinks: [],
  contactCount: 1,
  lastCommunicationAt: null,
  daysSinceLastCommunication: 4,
};
afterEach(cleanup);

describe('company social link entry', () => {
  it('provides a full-row URL field and submits a LinkedIn company feed address', () => {
    h.company = base;
    h.mutate.mockClear();
    const url = 'https://www.linkedin.com/company/magfast/posts/?feedView=all';
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CompanyLoader companyId="harbor.example" />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByTestId('button-edit-company'));
    fireEvent.click(screen.getByTestId('button-add-social'));
    const input = screen.getByRole('textbox', { name: 'LinkedIn URL' });
    const row = input.parentElement!;
    expect(row.className).toContain('grid-cols-[minmax(0,1fr)_auto]');
    expect(input.className).toContain('col-span-2');
    expect(input.className).toContain('min-w-0');
    fireEvent.change(input, { target: { value: url } });
    fireEvent.click(screen.getByTestId('button-save-company'));
    expect(h.mutate).toHaveBeenCalledWith({
      companyId: 'harbor.example',
      data: {
        name: base.name,
        website: '',
        socialLinks: [{ platform: 'linkedin', url }],
      },
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('company edit flow', () => {
  it('sends trimmed payload, keeps edits on failure and polling, invalidates on success', () => {
    h.company = base;
    const qc = new QueryClient();
    const inv = vi.spyOn(qc, 'invalidateQueries');
    const ui = () => (
      <QueryClientProvider client={qc}>
        <CompanyLoader companyId="harbor.example" />
      </QueryClientProvider>
    );
    const { rerender } = render(ui());
    fireEvent.click(screen.getByTestId('button-edit-company'));
    fireEvent.change(screen.getByTestId('input-company-name'), {
      target: { value: ' Harbor Freight ' },
    });
    fireEvent.click(screen.getByTestId('button-save-company'));
    expect(h.mutate).toHaveBeenCalledWith({
      companyId: 'harbor.example',
      data: { name: 'Harbor Freight', website: '', socialLinks: [] },
    });
    act(() =>
      h.opts!.mutation.onError({ status: 400, data: { error: 'Bad link' } }),
    );
    expect(screen.getByTestId('text-company-error').textContent).toBe(
      'Bad link',
    );
    h.company = { ...base, name: 'Polled Name' };
    rerender(ui());
    expect(
      (screen.getByTestId('input-company-name') as HTMLInputElement).value,
    ).toBe(' Harbor Freight ');
    act(() => h.opts!.mutation.onSuccess());
    expect(inv).toHaveBeenCalled();
    expect(screen.queryByTestId('form-company')).toBeNull();
  });
});
