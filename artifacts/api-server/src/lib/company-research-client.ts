import Anthropic from '@anthropic-ai/sdk';

export function managedResearchClient() {
  if (
    !process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY ||
    !process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL
  )
    throw new Error('research_ai_not_configured');
  return new Anthropic({
    apiKey: process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY,
    baseURL: process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL,
    timeout: 60_000,
    maxRetries: 0,
  });
}
