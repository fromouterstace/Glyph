// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({
  skills: [
    {
      id: 'sales/lead-triage',
      plugin: 'sales',
      name: 'Lead Triage',
      description: 'Prioritize leads from supplied notes.',
      inputGuide: 'Provide lead details and qualification criteria.',
      connectorMentions: ['CRM'],
      sourceFiles: ['sales/skills/lead-triage/SKILL.md'],
      sourceCommit: '5e504ae11498f2b8daa30d86b7dab97b2ecd8092',
    },
    {
      id: 'small-business/lead-triage',
      plugin: 'small-business',
      name: 'Lead Triage',
      description: 'Review small-business leads.',
      inputGuide: 'Provide lead details.',
      connectorMentions: ['CRM', 'email'],
      sourceFiles: ['small-business/skills/lead-triage/SKILL.md'],
      sourceCommit: '5e504ae11498f2b8daa30d86b7dab97b2ecd8092',
    },
  ],
  runs: [] as Array<Record<string, unknown>>,
  run: vi.fn(),
}));

vi.mock('@workspace/api-client-react', async (original) => ({
  ...(await original<object>()),
  getListAnthropicSkillRunsQueryKey: () => ['/api/glyph/anthropic-skills/runs'],
  useListAnthropicSkills: () => ({
    data: h.skills,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useListAnthropicSkillRuns: () => ({
    data: h.runs,
    isError: false,
    refetch: vi.fn(),
  }),
  useRunAnthropicSkill: () => ({
    mutate: h.run,
    isPending: false,
    isError: false,
  }),
}));

import AnthropicSdrPage from '../src/pages/anthropic-sdr';

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AnthropicSdrPage />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  h.runs = [];
  vi.clearAllMocks();
});

test('keeps same-named skills distinct by plugin and shows source input needs', () => {
  renderPage();
  expect(screen.getAllByText('Lead Triage').length).toBeGreaterThan(1);
  expect(
    screen.getByText(/Provide lead details and qualification criteria/),
  ).toBeTruthy();
  expect(screen.getByText(/None are connected to this runner/)).toBeTruthy();
  fireEvent.click(
    screen.getByTestId('button-skill-small-business-lead-triage'),
  );
  expect(
    screen.getByText('Small business · small-business/lead-triage'),
  ).toBeTruthy();
});

test('runs the selected skill with only the text the user supplied', () => {
  renderPage();
  fireEvent.change(screen.getByTestId('textarea-skill-input'), {
    target: { value: 'Lead: Morgan at Example Co. Notes: asked for a demo.' },
  });
  fireEvent.click(screen.getByTestId('button-run-skill'));
  expect(h.run).toHaveBeenCalledWith({
    data: {
      plugin: 'sales',
      skillId: 'lead-triage',
      input: 'Lead: Morgan at Example Co. Notes: asked for a demo.',
    },
  });
});

test('restores a saved result from the private run history', () => {
  const id = 'saved-run-1';
  h.runs = [
    {
      id,
      plugin: 'sales',
      skillId: 'lead-triage',
      skillName: 'Lead Triage',
      status: 'completed',
      result: 'Saved result after refresh.',
      failureCode: null,
      sourceCommit: '5e504ae11498f2b8daa30d86b7dab97b2ecd8092',
      sourceFiles: ['sales/skills/lead-triage/SKILL.md'],
      createdAt: '2026-12-29T08:00:00.000Z',
      startedAt: null,
      updatedAt: '2026-12-29T08:00:00.000Z',
    },
  ];
  renderPage();
  fireEvent.click(screen.getByTestId(`button-run-history-${id}`));
  expect(screen.getByText('Saved result after refresh.')).toBeTruthy();
});

test('distinguishes queued runs from runs being processed', () => {
  const sourceCommit = '5e504ae11498f2b8daa30d86b7dab97b2ecd8092';
  h.runs = [
    {
      id: 'queued-run',
      plugin: 'sales',
      skillId: 'lead-triage',
      skillName: 'Lead Triage',
      status: 'running',
      result: null,
      failureCode: null,
      sourceCommit,
      sourceFiles: ['sales/skills/lead-triage/SKILL.md'],
      createdAt: '2026-12-29T08:00:00.000Z',
      startedAt: null,
      updatedAt: '2026-12-29T08:00:00.000Z',
    },
    {
      id: 'active-run',
      plugin: 'sales',
      skillId: 'lead-triage',
      skillName: 'Lead Triage',
      status: 'running',
      result: null,
      failureCode: null,
      sourceCommit,
      sourceFiles: ['sales/skills/lead-triage/SKILL.md'],
      createdAt: '2026-12-29T08:00:00.000Z',
      startedAt: '2026-12-29T08:00:01.000Z',
      updatedAt: '2026-12-29T08:00:01.000Z',
    },
  ];
  renderPage();
  fireEvent.click(screen.getByTestId('button-run-history-queued-run'));
  expect(
    screen.getByText(/Waiting for your account’s next run slot/),
  ).toBeTruthy();
  fireEvent.click(screen.getByTestId('button-run-history-active-run'));
  expect(
    screen.getByText(/Anthropic is processing your supplied text/),
  ).toBeTruthy();
});
