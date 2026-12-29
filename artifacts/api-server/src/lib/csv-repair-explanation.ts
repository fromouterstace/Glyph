export async function explainCsvRepairs(findings: { status: string }[]) {
  const unavailable = {
    explanationStatus: 'unavailable' as const,
    explanation:
      'Claude explanations are unavailable. The deterministic findings remain valid; review them directly. No repair was applied.',
  };
  if (
    !process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY ||
    !process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL
  )
    return unavailable;
  // Only status counts leave Glyph. No CSV copy, email addresses, IDs or provider text.
  const counts: Record<string, number> = {};
  for (const item of findings)
    counts[item.status] = (counts[item.status] ?? 0) + 1;
  try {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const client = new Anthropic({
      apiKey: process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY,
      baseURL: process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL,
      timeout: 15_000,
      maxRetries: 0,
    });
    const response = await client.messages.create({
      model: 'claude-haiku-5-5',
      max_tokens: 8192,
      system:
        'Explain CSV repair findings in at most 150 words. You receive only trusted status counts. Proposed means exactly one eligible Lead matched an exact email, never a guessed identity. Ambiguous, conflicting, missing and ineligible rows require manual review. Never instruct anyone to bypass opt-outs, invent data, silently remove rows, rewrite outreach, update Salesforce, enroll or send. Approval here only changes CSV cells. Do not claim to have accessed Salesforce yourself or to have applied changes.',
      messages: [{ role: 'user', content: JSON.stringify(counts) }],
    });
    const explanation = response.content
      .flatMap((block) => (block.type === 'text' ? [block.text] : []))
      .join('\n')
      .trim();
    if (!explanation) return unavailable;
    return {
      explanationStatus: 'completed' as const,
      explanation: explanation
        .replace(/\p{Cc}/gu, (character) =>
          character === '\n' || character === '\t' ? character : '',
        )
        .slice(0, 4000),
    };
  } catch {
    // Provider exceptions may contain credentials or request data; never log them.
    return unavailable;
  }
}
