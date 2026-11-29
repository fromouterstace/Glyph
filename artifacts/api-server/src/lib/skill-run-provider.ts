import Anthropic from '@anthropic-ai/sdk';
import { loadSkill, skillCatalog, skillRevision } from './anthropic-skills';
import {
  loadSelectedSkills,
  parseSkillSelection,
  skillRoutingInstructions,
} from './skill-routing';
import {
  skillResultText,
  skillSystemInstructions,
  SkillRunError,
} from './skill-run-policy';
import { readCompanyResearch, researchCompany } from './company-research-store';
import type { SkillRunRow } from '@workspace/db';

async function savedContext(job: SkillRunRow) {
  if (!job.companyDomain) return null;
  const company = await researchCompany(job.ownerId, job.companyDomain);
  const findings = await readCompanyResearch(job.ownerId, job.companyDomain);
  return {
    name: company.name,
    domain: job.companyDomain,
    notice:
      'Saved public findings only; no fresh web search or mailbox/CRM access.',
    signals: findings.signals,
  };
}

export async function executeSkillRun(job: SkillRunRow) {
  if (
    !process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY ||
    !process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL
  )
    throw new SkillRunError(
      503,
      'The managed Claude connection is unavailable.',
    );
  const loaded = loadSkill(job.skillId);
  if (!loaded || job.revision !== skillRevision)
    throw new SkillRunError(
      422,
      'The pinned skill revision changed. Start a new run.',
    );
  const company = await savedContext(job);
  const client = new Anthropic({
    apiKey: process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY,
    baseURL: process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL,
    timeout: 60_000,
    maxRetries: 0,
  });
  const routing = await client.messages.create(
    {
      model: 'claude-sonnet-5-5',
      max_tokens: 1024,
      system: skillRoutingInstructions,
      messages: [
        {
          role: 'user',
          content: JSON.stringify({
            startingSkill: job.skillId,
            task: job.prompt,
            company,
            catalog: skillCatalog.map(({ id, description }) => ({
              id,
              description,
            })),
          }),
        },
      ],
    },
    { timeout: 20_000 },
  );
  const selected = loadSelectedSkills(
    parseSkillSelection(skillResultText(routing)),
  );
  const response = await client.messages.create({
    model: 'claude-sonnet-5-5',
    max_tokens: 8192,
    system: skillSystemInstructions,
    messages: [
      {
        role: 'user',
        content: JSON.stringify({
          workflow: selected.resources,
          selectedSkills: selected.skills.map(({ id }) => id),
          task: job.prompt,
          company,
          capabilities: {
            mode: 'draft_only',
            tools: [],
            externalActions: false,
          },
        }),
      },
    ],
  });
  const text = skillResultText(response);
  return skillResultText({
    stop_reason: 'end_turn',
    content: [
      {
        type: 'text',
        text: `${text}\n\nSkill instructions loaded: ${selected.skills.map(({ id }) => id).join(', ')}`,
      },
    ],
  });
}
