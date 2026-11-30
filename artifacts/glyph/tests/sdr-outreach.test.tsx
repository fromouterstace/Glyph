import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api, makeDraft, PREVIEW, resetApi } from './sdr-outreach-mocks';
import { SdrDraftDetail } from '@/components/sdr-draft-detail';
import { SdrAutomationSettings } from '@/components/sdr-automation-settings';
import { useSdrAutomation } from '@/hooks/use-sdr-automation';
import { editsError, patchStep } from '@/lib/sdr-outreach';

vi.mock('@workspace/api-client-react', async () =>
  (await import('./sdr-outreach-mocks')).apiModule(),
);
vi.mock('@/lib/glyph', async (orig) => ({
  ...(await orig<typeof import('@/lib/glyph')>()),
  useSession: () => ({ isLoaded: true, isSignedIn: true, canRequest: true }),
}));
vi.mock('wouter', () => ({
  Link: ({ href, children, ...p }: { href: string; children: ReactNode }) => (
    <a href={href} {...p}>
      {children}
    </a>
  ),
}));

function wrap(ui: ReactNode) {
  const qc = new QueryClient();
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}
function Settings() {
  return <SdrAutomationSettings ctl={useSdrAutomation()} />;
}
const click = (id: string) => fireEvent.click(screen.getByTestId(id));
const btn = (id: string) => screen.getByTestId(id) as HTMLButtonElement;

beforeEach(resetApi);
afterEach(cleanup);

it('requires offering length and explicit credit consent before enabling', () => {
  api.automation = {
    enabled: false,
    offering: '',
    baselineAt: null,
    dailyLimit: 10,
    pending: 2,
    notice: '',
  };
  wrap(<Settings />);
  expect(screen.getByTestId('text-automation-limit').textContent).toContain(
    '10',
  );
  click('button-edit-automation');
  click('toggle-automation-enabled');
  fireEvent.change(screen.getByTestId('input-automation-offering'), {
    target: { value: 'too short' },
  });
  expect(btn('button-save-automation').disabled).toBe(true);
  const offer = 'We run creative production sprints for launch teams.';
  fireEvent.change(screen.getByTestId('input-automation-offering'), {
    target: { value: offer },
  });
  expect(btn('button-save-automation').disabled).toBe(true);
  click('checkbox-automation-confirm');
  click('button-save-automation');
  expect(api.m.automation.mutate).toHaveBeenCalledWith({
    data: { enabled: true, offering: offer, confirmed: true },
  });
});

it('pausing needs no consent and explains its scope', () => {
  api.automation = {
    enabled: true,
    offering: 'x'.repeat(40),
    baselineAt: null,
    dailyLimit: 10,
    pending: 0,
    notice: '',
  };
  wrap(<Settings />);
  click('button-edit-automation');
  click('toggle-automation-enabled');
  expect(screen.getByTestId('text-pause-scope').textContent).toContain(
    'explicitly enrolled',
  );
  click('button-save-automation');
  expect(api.m.automation.mutate.mock.calls[0][0].data.enabled).toBe(false);
});

it('edits exactly three steps and drops stale formatted copy', () => {
  const s = { subject: 'a', body: 'b', bodyHtml: '<p>b</p>', delayHours: 0 };
  expect(patchStep(s, { body: 'new' }).bodyHtml).toBeUndefined();
  expect(patchStep(s, { subject: 'z' }).bodyHtml).toBe('<p>b</p>');
  expect(editsError({ steps: [s, s], recipientIds: [] })).toMatch(/Exactly 3/);
  expect(
    editsError({ steps: [s, s, { ...s, delayHours: -1 }], recipientIds: [] }),
  ).toMatch(/delay/);
});

it('saves edits with revision and keeps them across polling and 409', () => {
  api.draft = makeDraft();
  const { rerender } = wrap(<SdrDraftDetail id="d1" />);
  fireEvent.change(screen.getByTestId('input-step-body-1'), {
    target: { value: 'My edit' },
  });
  api.draft = makeDraft({ updatedAt: '2025-01-03T00:00:00Z' });
  rerender(
    <QueryClientProvider client={new QueryClient()}>
      <SdrDraftDetail id="d1" />
    </QueryClientProvider>,
  );
  expect(
    (screen.getByTestId('input-step-body-1') as HTMLTextAreaElement).value,
  ).toBe('My edit');
  click('button-save-draft');
  const sent = api.m.update.mutate.mock.calls[0][0];
  expect(sent.data.revision).toBe(3);
  expect(sent.data.steps).toHaveLength(3);
  expect(sent.data.steps[1].bodyHtml).toBeUndefined();
  act(() => api.m.update.opts.mutation?.onError?.({ status: 409 }));
  expect(screen.getByTestId('text-draft-stale')).toBeTruthy();
  expect(
    (screen.getByTestId('input-step-body-1') as HTMLTextAreaElement).value,
  ).toBe('My edit');
});

it('previews only on click and switches recipient', () => {
  api.draft = makeDraft();
  wrap(<SdrDraftDetail id="d1" />);
  expect(api.m.preview.mutate).not.toHaveBeenCalled();
  click('button-preview-draft');
  expect(api.m.preview.mutate).toHaveBeenCalledWith({
    id: 'd1',
    data: { revision: 3 },
  });
  act(() => api.m.preview.opts.mutation?.onSuccess?.(PREVIEW));
  expect(screen.getByTestId('text-preview-subject-0').textContent).toBe(
    'Hi Ada',
  );
  fireEvent.change(screen.getByTestId('select-preview-recipient'), {
    target: { value: 'c2' },
  });
  expect(api.m.preview.mutate).toHaveBeenLastCalledWith({
    id: 'd1',
    data: { revision: 3, contactId: 'c2' },
  });
});

it('approval requires preview and consent and never enrolls', () => {
  api.draft = makeDraft();
  wrap(<SdrDraftDetail id="d1" />);
  expect(btn('button-approve-draft').disabled).toBe(true);
  click('button-preview-draft');
  act(() => api.m.preview.opts.mutation?.onSuccess?.(PREVIEW));
  expect(btn('button-approve-draft').disabled).toBe(true);
  click('checkbox-approve-confirm');
  click('button-approve-draft');
  expect(api.m.approve.mutate).toHaveBeenCalledWith({
    id: 'd1',
    data: { revision: 3, previewToken: PREVIEW.previewToken, confirmed: true },
  });
  expect(api.m.enroll.mutate).not.toHaveBeenCalled();
});

it('enrollment is separate and shows rejection without faking success', () => {
  api.draft = makeDraft({
    status: 'approved',
    approvedAt: '2025-01-04T00:00:00Z',
  });
  wrap(<SdrDraftDetail id="d1" />);
  expect(btn('button-enroll-draft').disabled).toBe(true);
  click('checkbox-enroll-confirm');
  click('button-enroll-draft');
  expect(api.m.enroll.mutate).toHaveBeenCalledWith({
    id: 'd1',
    data: { revision: 3, confirmed: true },
  });
  act(() =>
    api.m.enroll.opts.mutation?.onError?.({
      status: 403,
      data: { error: 'Preview environments cannot send.' },
    }),
  );
  expect(screen.getByTestId('text-review-error').textContent).toContain(
    'Preview environments',
  );
  expect(screen.queryByTestId('panel-enrolled')).toBeNull();
});

it('enrolled drafts are locked, link the sequence and label evidence safely', () => {
  api.draft = makeDraft({ status: 'enrolled', sequenceId: 'seq9' });
  wrap(<SdrDraftDetail id="d1" />);
  expect(btn('input-step-subject-0').disabled).toBe(true);
  expect(screen.queryByTestId('button-retry-draft')).toBeNull();
  expect(screen.getByTestId('link-draft-sequence').getAttribute('href')).toBe(
    '/sequences/seq9',
  );
  expect(
    screen.getByTestId('text-evidence-verification-1').textContent,
  ).toContain('Provider reported');
  expect(screen.queryByTestId('link-evidence-1')).toBeNull();
  expect(screen.getByTestId('link-evidence-0').getAttribute('href')).toBe(
    'https://northwind.io/news',
  );
});

it('syncs the first subject to follow-ups, which are read-only with an explanation', () => {
  api.draft = makeDraft();
  wrap(<SdrDraftDetail id="d1" />);
  const subj = (i: number) =>
    screen.getByTestId(`input-step-subject-${i}`) as HTMLInputElement;
  expect(subj(0).readOnly).toBe(false);
  expect(subj(1).readOnly && subj(2).readOnly).toBe(true);
  expect(screen.getByTestId('text-step-subject-note-1').textContent).toContain(
    'keep the first subject',
  );
  expect(screen.queryByTestId('text-step-subject-note-0')).toBeNull();
  fireEvent.change(subj(0), { target: { value: 'New thread' } });
  expect([subj(1).value, subj(2).value]).toEqual(['New thread', 'New thread']);
  fireEvent.change(subj(1), { target: { value: 'Rogue' } });
  expect(subj(1).value).toBe('New thread');
  fireEvent.change(screen.getByTestId('input-step-body-2'), {
    target: { value: 'Own body' },
  });
  click('button-save-draft');
  const steps = api.m.update.mutate.mock.calls[0][0].data.steps;
  expect(steps.map((s: { subject: string }) => s.subject)).toEqual([
    'New thread',
    'New thread',
    'New thread',
  ]);
  expect(steps[2].body).toBe('Own body');
  expect(
    editsError({
      steps: [steps[0], steps[1], { ...steps[2], subject: 'x' }],
      recipientIds: [],
    }),
  ).toMatch(/share the first subject/);
});

it('renders formatted preview safely and keeps the plain-text fallback', () => {
  api.draft = makeDraft();
  wrap(<SdrDraftDetail id="d1" />);
  click('button-preview-draft');
  const html =
    '<p><strong>Hi Ada</strong></p><img src="https://track.example/x.png"><script>alert(1)</script><a href="javascript:alert(1)">bad</a>';
  const steps = PREVIEW.steps.map((s, i) =>
    i === 0 ? { ...s, bodyHtml: html } : s,
  );
  act(() => api.m.preview.opts.mutation?.onSuccess?.({ ...PREVIEW, steps }));
  const box = screen.getByTestId('html-preview-body-0');
  expect(box.querySelector('strong')?.textContent).toBe('Hi Ada');
  expect(box.querySelector('img, script')).toBeNull();
  expect(box.querySelector('a')?.getAttribute('href')).toBeNull();
  expect(screen.getByTestId('text-preview-body-0').textContent).toBe(
    'Resolved 1',
  );
  expect(screen.queryByTestId('html-preview-body-1')).toBeNull();
});

it('enrollment consent covers permission to contact and automatic sending', () => {
  api.draft = makeDraft({
    status: 'approved',
    approvedAt: '2025-01-04T00:00:00Z',
  });
  wrap(<SdrDraftDetail id="d1" />);
  const text =
    screen.getByTestId('checkbox-enroll-confirm').closest('label')
      ?.textContent ?? '';
  expect(text).toContain('permission to contact this approved recipient');
  expect(text).toContain('send these three emails automatically');
  expect(screen.getByTestId('panel-enroll').textContent).toContain(
    'Enroll 1 recipient',
  );
  expect(screen.getByTestId('panel-enroll').textContent).not.toContain(
    '1 recipients',
  );
});

it('a changed preview requires acknowledgment again', () => {
  api.draft = makeDraft();
  wrap(<SdrDraftDetail id="d1" />);
  const ack = () =>
    screen.getByTestId('checkbox-approve-confirm') as HTMLInputElement;
  click('button-preview-draft');
  act(() => api.m.preview.opts.mutation?.onSuccess?.(PREVIEW));
  click('checkbox-approve-confirm');
  expect(ack().checked).toBe(true);
  act(() =>
    api.m.preview.opts.mutation?.onSuccess?.({
      ...PREVIEW,
      previewToken: 'b'.repeat(64),
    }),
  );
  expect(ack().checked).toBe(false);
  expect(btn('button-approve-draft').disabled).toBe(true);
  fireEvent.change(screen.getByTestId('input-step-body-0'), {
    target: { value: 'Edited' },
  });
  expect(ack().checked).toBe(false);
});

it('an enrollment 409 is reported as blocked, not as an edit conflict', () => {
  api.draft = makeDraft({
    status: 'approved',
    approvedAt: '2025-01-04T00:00:00Z',
  });
  wrap(<SdrDraftDetail id="d1" />);
  click('checkbox-enroll-confirm');
  click('button-enroll-draft');
  act(() =>
    api.m.enroll.opts.mutation?.onError?.(
      Object.assign(
        new Error('Enrollment is only allowed in published Glyph.'),
        { status: 409 },
      ),
    ),
  );
  expect(screen.getByTestId('text-review-error').textContent).toContain(
    'not completed by this request',
  );
  expect(screen.getByTestId('text-review-error').textContent).toContain(
    'Enrollment is only allowed in published Glyph.',
  );
  expect(screen.queryByTestId('text-draft-stale')).toBeNull();
  expect(screen.queryByTestId('panel-enrolled')).toBeNull();
  expect(
    (screen.getByTestId('checkbox-enroll-confirm') as HTMLInputElement).checked,
  ).toBe(false);
});
