import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { SalesforceSequencePreview } from '@workspace/api-client-react';
import { SalesforceCopyPreview } from '@/components/salesforce-copy-preview';
const h = vi.hoisted(() => ({
  mutate: vi.fn(),
  reset: vi.fn(),
  data: undefined as SalesforceSequencePreview | undefined,
  pending: false,
  error: false,
}));
vi.mock('@workspace/api-client-react', () => ({
  usePreviewSalesforceSequence: () => ({
    mutate: h.mutate,
    reset: h.reset,
    data: h.data,
    isPending: h.pending,
    isError: h.error,
    error: new Error('Missing company'),
  }),
}));
const leads = [
  {
    id: 'lead-a',
    firstName: 'Ada',
    lastName: 'Lovelace',
    company: 'Engine Co',
    email: 'ada@example.invalid',
    disabledReason: null,
  },
  {
    id: 'lead-b',
    firstName: 'Other',
    lastName: 'Person',
    company: 'Other Co',
    email: 'other@example.invalid',
    disabledReason: 'Opted out',
  },
];
const renderPreview = (
  disabled = false,
  onPreviewChange?: (ready: boolean) => void,
) =>
  render(
    <SalesforceCopyPreview
      sequenceId="sequence-a"
      organizationId="org-a"
      leads={leads}
      disabled={disabled}
      onPreviewChange={onPreviewChange}
    />,
  );
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  h.data = undefined;
  h.pending = false;
  h.error = false;
});
it('previews only a chosen eligible Lead using IDs, without enrollment', () => {
  renderPreview();
  const button = screen.getByRole('button', {
    name: 'Preview saved copy',
  }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(screen.queryByRole('option', { name: /other@example/ })).toBeNull();
  fireEvent.change(
    screen.getByRole('combobox', { name: 'Preview recipient' }),
    { target: { value: 'lead-a' } },
  );
  fireEvent.click(button);
  expect(h.mutate).toHaveBeenCalledWith(
    {
      data: {
        sequenceId: 'sequence-a',
        organizationId: 'org-a',
        leadId: 'lead-a',
      },
    },
    { onSuccess: expect.any(Function) },
  );
  expect(screen.getByText(/no email is sent or scheduled/)).toBeTruthy();
});
it('unlocks review only after preview success and resets it when the recipient changes', () => {
  const onPreviewChange = vi.fn();
  renderPreview(false, onPreviewChange);
  const recipient = screen.getByRole('combobox', { name: 'Preview recipient' });
  fireEvent.change(recipient, { target: { value: 'lead-a' } });
  expect(onPreviewChange).toHaveBeenLastCalledWith(false);
  fireEvent.click(screen.getByRole('button', { name: 'Preview saved copy' }));
  expect(onPreviewChange).not.toHaveBeenCalledWith(true);
  const callbacks = h.mutate.mock.calls[0][1] as { onSuccess: () => void };
  callbacks.onSuccess();
  expect(onPreviewChange).toHaveBeenLastCalledWith(true);
  fireEvent.change(recipient, { target: { value: '' } });
  expect(onPreviewChange).toHaveBeenLastCalledWith(false);
});
it('renders personalized subject and safe rich body without executing markup', () => {
  h.data = {
    recipientEmail: 'ada@example.invalid',
    steps: [
      {
        subject: 'Engine Co launch',
        body: 'Hello Ada',
        bodyHtml:
          '<p>Hello <strong>Ada</strong><script>window.bad=true</script></p>',
        delayHours: 0,
      },
    ],
  };
  const view = renderPreview();
  expect(screen.getByText('Step 1: Engine Co launch')).toBeTruthy();
  expect(screen.getByText('Ada')).toBeTruthy();
  expect(view.container.querySelector('script')).toBeNull();
});
it('explains missing fields and clears the previous result when the recipient changes', () => {
  h.error = true;
  renderPreview();
  expect(screen.getByRole('alert').textContent).toContain('Missing company');
  fireEvent.change(
    screen.getByRole('combobox', { name: 'Preview recipient' }),
    { target: { value: 'lead-a' } },
  );
  expect(h.reset).toHaveBeenCalled();
});
it('does not allow preview requests during another pending action', () => {
  renderPreview(true);
  expect(
    (
      screen.getByRole('combobox', {
        name: 'Preview recipient',
      }) as HTMLSelectElement
    ).disabled,
  ).toBe(true);
  expect(
    (
      screen.getByRole('button', {
        name: 'Preview saved copy',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
});
