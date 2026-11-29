import { useState } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Router } from 'wouter';
import { memoryLocation } from 'wouter/memory-location';
import type { SdrRun, SdrSkill } from '@workspace/api-client-react';

type MutOpts = {
  onSuccess: (r: SdrRun) => void;
  onError: (e: unknown) => void;
};
const h = vi.hoisted(() => ({
  skills: {} as Record<string, unknown>,
  runs: {} as Record<string, unknown>,
  run: {} as Record<string, unknown>,
  runsOpts: null as null | { query: { refetchInterval?: unknown } },
  mutate: vi.fn(),
}));
vi.mock('@/lib/glyph', async (orig) => ({
  ...(await orig<object>()),
  useSession: () => ({ isSignedIn: true, canRequest: true }),
}));
vi.mock('@workspace/api-client-react', async (orig) => ({
  ...(await orig<object>()),
  useListSdrSkills: () => h.skills,
  useListSdrRuns: (o: typeof h.runsOpts) => ((h.runsOpts = o), h.runs),
  useGetSdrRun: () => h.run,
  useCreateSdrRun: () => ({ mutate: h.mutate, isPending: false }),
}));
import AnthropicSdrPage from '../src/pages/anthropic-sdr';

const skills: SdrSkill[] = [
  {
    id: 'call-prep',
    plugin: 'sales',
    name: 'Call prep',
    description: 'Prepare for a discovery call',
    path: 'sales/skills/call-prep/SKILL.md',
    revision: 'abc1234567890',
    mode: 'draft_only',
    sourceUrl: 'https://github.com/anthropics/plugins/sales/call-prep',
  },
  {
    id: 'campaign-brief',
    plugin: 'marketing',
    name: 'Campaign brief',
    description: 'Write a campaign brief',
    path: 'marketing/skills/campaign-brief/SKILL.md',
    revision: 'abc1234567890',
    mode: 'draft_only',
    sourceUrl: 'https://github.com/anthropics/plugins/marketing/campaign-brief',
  },
];
const run = (o: Partial<SdrRun> = {}): SdrRun => ({
  id: 'r1',
  skillId: 'call-prep',
  revision: 'abc1234567890',
  prompt: 'Prep for call with Harborline ops lead',
  companyDomain: null,
  status: 'completed',
  result: '<img src=x onerror="alert(1)"><b>Bold</b> https://evil.example',
  error: null,
  createdAt: '2025-03-02T10:00:00Z',
  updatedAt: '2025-03-02T10:01:00Z',
  mode: 'draft_only',
  ...o,
});
const refetch = vi.fn();

beforeEach(() => {
  h.mutate.mockReset();
  h.skills = {
    data: {
      skills,
      notice: 'Draft-only server notice text',
      revision: 'abc1234567890',
    },
    isLoading: false,
    isError: false,
    refetch,
  };
  h.runs = { data: [run()], isLoading: false, isError: false, refetch };
  h.run = { data: run(), isLoading: false, isError: false, refetch };
});
afterEach(cleanup);

let bump: () => void = () => {};
function Harness() {
  const [n, setN] = useState(0);
  bump = () => setN(n + 1);
  return <AnthropicSdrPage />;
}
function mount(path = '/anthropic-sdr') {
  const [p, q] = path.split('?');
  const { hook, searchHook } = memoryLocation({
    path: p,
    searchPath: q ?? '',
  } as never);
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <Router hook={hook} searchHook={searchHook}>
        <Harness />
      </Router>
    </QueryClientProvider>,
  );
}

function fillAndConsent() {
  fireEvent.click(screen.getByTestId('button-skill-call-prep'));
  fireEvent.change(screen.getByTestId('input-prompt'), {
    target: { value: 'Draft an opener for the ops lead' },
  });
  fireEvent.change(screen.getByTestId('input-company-domain'), {
    target: { value: '  ' },
  });
  fireEvent.click(screen.getByTestId('checkbox-consent'));
}

it('shows the server notice, filters by plugin and search, and links sources safely', () => {
  mount();
  expect(screen.getByTestId('text-server-notice').textContent).toContain(
    'Draft-only server notice text',
  );
  fireEvent.click(screen.getByTestId('button-plugin-marketing'));
  expect(screen.queryByTestId('button-skill-call-prep')).toBeNull();
  fireEvent.click(screen.getByTestId('button-plugin-all'));
  fireEvent.change(screen.getByTestId('input-skill-search'), {
    target: { value: 'zzz' },
  });
  expect(screen.getByTestId('state-skills-empty')).toBeTruthy();
  fireEvent.change(screen.getByTestId('input-skill-search'), {
    target: { value: 'call' },
  });
  fireEvent.click(screen.getByTestId('button-skill-call-prep'));
  const link = screen.getByTestId('link-skill-source');
  expect(link.getAttribute('target')).toBe('_blank');
  expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  expect(h.runsOpts?.query.refetchInterval).toBe(5000);
  expect(screen.getByText(/Claude considers all 88 skills/)).toBeTruthy();
});

it('starts with account research so a user can enter a task without manually choosing a skill', () => {
  h.skills.data = {
    ...(h.skills.data as object),
    skills: [
      ...skills,
      { ...skills[0], id: 'sales:account-research', name: 'account research' },
    ],
  };
  mount();
  expect(screen.getByTestId('input-prompt')).toBeTruthy();
  expect(screen.getByText('Starting point: account research')).toBeTruthy();
});

it('requires consent and valid length, omits blank domain, and never offers Send', () => {
  mount();
  fireEvent.click(screen.getByTestId('button-skill-call-prep'));
  const start = screen.getByTestId('button-start-run') as HTMLButtonElement;
  fireEvent.change(screen.getByTestId('input-prompt'), {
    target: { value: 'short' },
  });
  fireEvent.click(screen.getByTestId('checkbox-consent'));
  expect(start.disabled).toBe(true);
  fireEvent.click(screen.getByTestId('checkbox-consent'));
  fillAndConsent();
  expect(start.disabled).toBe(false);
  fireEvent.click(start);
  const data = h.mutate.mock.calls[0][0].data;
  expect(data).toMatchObject({ skillId: 'call-prep', confirmed: true });
  expect('companyDomain' in data).toBe(false);
  expect(typeof data.requestKey).toBe('string');
  expect(screen.queryByText(/^send$/i)).toBeNull();
  expect(screen.queryByText(/approve/i)).toBeNull();
});

it('reuses the request key on ambiguous retry and renews it when inputs change', () => {
  mount();
  fillAndConsent();
  fireEvent.click(screen.getByTestId('button-start-run'));
  const first = h.mutate.mock.calls[0];
  act(() => (first[1] as MutOpts).onError(new Error('Failed to fetch')));
  expect(screen.getByTestId('text-create-error').textContent).toContain(
    'Failed to fetch',
  );
  fireEvent.click(screen.getByTestId('button-start-run'));
  expect(h.mutate.mock.calls[1][0].data.requestKey).toBe(
    first[0].data.requestKey,
  );
  fireEvent.change(screen.getByTestId('input-prompt'), {
    target: { value: 'A different task entirely here' },
  });
  fireEvent.click(screen.getByTestId('button-start-run'));
  expect(h.mutate.mock.calls[2][0].data.requestKey).not.toBe(
    first[0].data.requestKey,
  );
});

it('renders model output as inert text from a reloaded run link', () => {
  const { container } = mount('/anthropic-sdr?run=r1');
  const out = screen.getByTestId('text-run-result');
  expect(out.textContent).toContain('<img src=x');
  expect(container.querySelector('img')).toBeNull();
  expect(container.querySelector('b')).toBeNull();
  expect(out.querySelector('a')).toBeNull();
});

it('retries a failed run only as a new request with renewed consent', () => {
  h.run = {
    data: run({
      status: 'failed',
      result: null,
      error: 'Upstream limit',
      companyDomain: 'harborline.co',
    }),
    isLoading: false,
    isError: false,
    refetch,
  };
  mount('/anthropic-sdr?run=r1');
  expect(screen.getByTestId('text-run-error').textContent).toBe(
    'Upstream limit',
  );
  fireEvent.click(screen.getByTestId('button-retry-as-new'));
  expect(
    (screen.getByTestId('input-prompt') as HTMLTextAreaElement).value,
  ).toContain('Harborline');
  expect(
    (screen.getByTestId('input-company-domain') as HTMLInputElement).value,
  ).toBe('harborline.co');
  expect(
    (screen.getByTestId('checkbox-consent') as HTMLInputElement).checked,
  ).toBe(false);
  expect(h.mutate).not.toHaveBeenCalled();
});

it('shows history errors with retry and an empty history state', () => {
  h.runs = {
    data: undefined,
    isLoading: false,
    isError: true,
    error: new Error('History down'),
    refetch,
  };
  mount();
  expect(screen.getByText('History down')).toBeTruthy();
  fireEvent.click(screen.getByTestId('button-retry'));
  expect(refetch).toHaveBeenCalled();
  cleanup();
  h.runs = { data: [], isLoading: false, isError: false, refetch };
  mount();
  expect(screen.getByTestId('state-empty').textContent).toContain(
    'No runs yet',
  );
});

it('keeps in-progress context edits and consent when polled data changes', () => {
  h.run = {
    data: run({ status: 'running', result: null }),
    isLoading: false,
    isError: false,
    refetch,
  };
  mount('/anthropic-sdr?run=r1');
  fillAndConsent();
  fireEvent.change(screen.getByTestId('input-company-domain'), {
    target: { value: 'harborline.co' },
  });
  h.runs = {
    data: [run({ id: 'r2', status: 'queued' }), run()],
    isLoading: false,
    isError: false,
    refetch,
  };
  h.run = {
    data: run({ status: 'completed', result: 'Fresh draft' }),
    isLoading: false,
    isError: false,
    refetch,
  };
  h.skills = {
    ...h.skills,
    data: { skills: [...skills], notice: 'Updated notice', revision: 'def' },
  };
  act(() => bump());
  expect(screen.getByTestId('text-run-result').textContent).toBe('Fresh draft');
  expect(screen.getByTestId('text-server-notice').textContent).toContain(
    'Updated notice',
  );
  expect(
    (screen.getByTestId('input-prompt') as HTMLTextAreaElement).value,
  ).toBe('Draft an opener for the ops lead');
  expect(
    (screen.getByTestId('input-company-domain') as HTMLInputElement).value,
  ).toBe('harborline.co');
  expect(
    (screen.getByTestId('checkbox-consent') as HTMLInputElement).checked,
  ).toBe(true);
});
