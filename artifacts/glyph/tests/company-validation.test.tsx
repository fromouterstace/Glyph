import { describe, expect, it } from 'vitest';
import {
  isCompanyQueryKey,
  validateInput,
} from '../src/components/company-profile';
import {
  getGetCompanyQueryKey,
  getListCompaniesQueryKey,
} from '@workspace/api-client-react';

const f = (website: string, links: [string, string][] = []) => ({
  name: 'Harbor',
  website,
  socialLinks: links.map(([platform, url]) => ({
    platform: platform as 'x',
    url,
  })),
});

describe('company form pre-checks', () => {
  it('requires https without credentials or ports', () => {
    expect(validateInput(f('http://harbor.example'))).toMatch(/https/);
    expect(validateInput(f('https://a:b@harbor.example'))).toMatch(/username/);
    expect(validateInput(f('https://harbor.example:8443'))).toMatch(/port/);
    expect(validateInput(f('https://harbor.example'))).toBeNull();
  });
  it('rejects duplicate platforms', () => {
    expect(
      validateInput(
        f('', [
          ['x', 'https://x.com/a'],
          ['x', 'https://x.com/b'],
        ]),
      ),
    ).toMatch(/Only one X/);
  });
  it('matches every list and detail variant', () => {
    expect(
      isCompanyQueryKey(getListCompaniesQueryKey({ offset: 50, search: 'h' })),
    ).toBe(true);
    expect(
      isCompanyQueryKey(getGetCompanyQueryKey('harbor.example', { offset: 0 })),
    ).toBe(true);
    expect(isCompanyQueryKey(['/api/glyph/contacts'])).toBe(false);
  });
});
