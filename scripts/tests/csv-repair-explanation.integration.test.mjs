import { afterEach, expect, test, vi } from 'vitest';
const ai = vi.hoisted(() => ({ create: vi.fn(), options: vi.fn() }));
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    constructor(options) {
      ai.options(options);
      this.messages = { create: ai.create };
    }
  },
}));
import { explainCsvRepairs } from '../../artifacts/api-server/src/lib/csv-repair-explanation';
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
test('sends only status counts, not identifiers, copy or provider messages, to Claude', async () => {
  vi.stubEnv('AI_INTEGRATIONS_ANTHROPIC_API_KEY', 'fixture-not-a-real-key');
  vi.stubEnv('AI_INTEGRATIONS_ANTHROPIC_BASE_URL', 'https://fixture.invalid');
  ai.create.mockResolvedValue({
    content: [{ type: 'text', text: 'Review the proposed change.' }],
  });
  const result = await explainCsvRepairs([
    {
      status: 'proposed',
      email: 'private@example.invalid',
      body: 'Private outreach',
      leadId: '00Q000000000001AAA',
    },
  ]);
  expect(result.explanationStatus).toBe('completed');
  expect(ai.create.mock.calls[0][0].messages).toEqual([
    { role: 'user', content: '{"proposed":1}' },
  ]);
  expect(ai.options).toHaveBeenCalledWith(
    expect.objectContaining({ timeout: 15000, maxRetries: 0 }),
  );
});
test('reports provider failures and missing configuration explicitly without emitting unsafe provider text', async () => {
  vi.stubEnv('AI_INTEGRATIONS_ANTHROPIC_API_KEY', '');
  expect((await explainCsvRepairs([])).explanationStatus).toBe('unavailable');
  expect(ai.create).not.toHaveBeenCalled();
  vi.stubEnv('AI_INTEGRATIONS_ANTHROPIC_API_KEY', 'fixture-not-a-real-key');
  vi.stubEnv('AI_INTEGRATIONS_ANTHROPIC_BASE_URL', 'https://fixture.invalid');
  ai.create.mockRejectedValue(new Error('sensitive provider body'));
  const result = await explainCsvRepairs([]);
  expect(result.explanationStatus).toBe('unavailable');
  expect(result.explanation).not.toContain('sensitive');
});
