import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Company } from '@workspace/api-client-react';
import {
  CompanyLinks,
  companyToInput,
  sinceLabel,
  validateInput,
} from '../src/components/company-profile';

const company: Company = {
  id: 'harbor.example',
  domain: 'harbor.example',
  name: 'harbor.example',
  website: 'https://harbor.example',
  websiteSuggested: true,
  socialLinks: [
    { platform: 'linkedin', url: 'https://linkedin.example/c/harbor' },
  ],
  contactCount: 3,
  lastCommunicationAt: null,
  daysSinceLastCommunication: 12,
};

describe('company profile', () => {
  it('labels suggested websites and opens links safely', () => {
    const html = renderToStaticMarkup(<CompanyLinks company={company} />);
    expect(html).toContain('suggested');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('LinkedIn');
  });

  it('keeps suggested website blank when editing', () => {
    expect(companyToInput(company).website).toBe('');
    expect(sinceLabel(12)).toContain('12 days');
    expect(sinceLabel(null)).toBe('No stored correspondence');
  });

  it('rejects non-https social links', () => {
    const bad = {
      name: 'Harbor',
      website: '',
      socialLinks: [{ platform: 'x' as const, url: 'http://x.com/a' }],
    };
    expect(validateInput(bad)).toMatch(/X link/);
  });
});
