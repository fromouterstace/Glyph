import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { CompanyResearchResult } from '@workspace/api-client-react';

const h = vi.hoisted(() => ({
  hook: {} as unknown,
  toggle: vi.fn(),
  request: vi.fn(),
}));
vi.mock('@/components/company-research-hooks', () => ({
  useCompanyResearch: () => h.hook,
}));
import { CompanyResearchPanel } from '../src/components/company-research';

function setup(
  result: CompanyResearchResult | null = null,
  options: {
    status?: string;
    error?: boolean;
    enabled?: boolean;
    readonly?: boolean;
  } = {},
) {
  h.hook = {
    companyId: 'company.example',
    canRequest: !options.readonly,
    readOnly: !!options.readonly,
    settings: {
      data: { enabled: options.enabled ?? true, baselineComplete: true },
      isError: false,
      isPending: false,
    },
    research: {
      data: {
        result,
        completedAt: result ? result.checkedAt : null,
        job: options.status
          ? {
              id: 'job',
              status: options.status,
              attempts: 1,
              updatedAt: '2026-12-05T12:00:00Z',
              failureCode:
                options.status === 'failed' ? 'source_unavailable' : null,
            }
          : null,
      },
      isError: !!options.error,
      isPending: false,
      refetch: vi.fn(),
    },
    toggle: { mutate: h.toggle, isPending: false },
    request: { mutate: h.request, isPending: false },
  };
  return render(<CompanyResearchPanel companyId="company.example" />);
}
const findings = (): CompanyResearchResult => ({
  checkedAt: '2026-12-05T12:00:00Z',
  adPlatforms: [
    {
      platform: 'meta',
      status: 'active_ads_found',
      market: 'US',
      libraryUrl: 'https://www.facebook.com/ads/library/?q=company',
      ads: [
        {
          url: 'https://www.facebook.com/ads/library/?id=123',
          title: 'Company ad',
          featured: true,
          needsImprovement: true,
          status: 'active',
        },
      ],
    },
    { platform: 'google', status: 'unable_to_verify', market: 'US', ads: [] },
  ],
  websitePlatforms: [
    'shopify',
    'wix',
    'wordpress',
    'woocommerce',
    'webflow',
    'squarespace',
  ].map((name, index) => ({
    name: name as CompanyResearchResult['websitePlatforms'][number]['name'],
    status:
      index === 0
        ? 'detected'
        : index === 1
          ? 'not_detected'
          : 'unable_to_verify',
    evidenceUrls: index < 2 ? ['https://company.example'] : [],
  })),
  technologies: [
    {
      name: 'React',
      category: 'framework',
      status: 'detected',
      evidenceUrls: ['https://company.example'],
    },
  ],
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it('queues a company and explicitly toggles discovery without inventing findings', () => {
  setup();
  fireEvent.click(screen.getByTestId('button-request-research'));
  expect(h.request).toHaveBeenCalledWith({ companyId: 'company.example' });
  fireEvent.click(screen.getByTestId('checkbox-research-enabled'));
  expect(h.toggle).toHaveBeenCalledWith({ data: { enabled: false } });
  expect(screen.queryByTestId('section-research-findings')).toBeNull();
});
it('disables duplicate work while queued, disabled or read-only', () => {
  const view = setup(null, { status: 'pending' });
  expect(
    screen.getByTestId('button-request-research').hasAttribute('disabled'),
  ).toBe(true);
  view.unmount();
  setup(null, { enabled: false, readonly: true });
  expect(
    screen.getByTestId('checkbox-research-enabled').hasAttribute('disabled'),
  ).toBe(true);
  expect(
    screen.getByTestId('button-request-research').hasAttribute('disabled'),
  ).toBe(true);
});
it('shows individual ad links, each requested grouping and distinct detection states with evidence', () => {
  setup(findings(), { status: 'completed' });
  expect(
    screen.getByTestId('check-website-shopify').getAttribute('data-status'),
  ).toBe('detected');
  expect(
    screen.getByTestId('check-website-wix').getAttribute('data-status'),
  ).toBe('not_detected');
  expect(
    screen.getByTestId('check-website-wordpress').getAttribute('data-status'),
  ).toBe('unable_to_verify');
  expect(screen.getAllByRole('link', { name: /Company ad/ })).toHaveLength(2);
  for (const link of screen.getAllByRole('link', { name: /Company ad/ })) {
    expect(link.getAttribute('href')).toBe(
      'https://www.facebook.com/ads/library/?id=123',
    );
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  }
  expect(screen.getByText('React')).toBeTruthy();
  expect(
    screen.getByTestId('button-request-research').hasAttribute('disabled'),
  ).toBe(true);
  expect(screen.getByText(/not proven performance winners/)).toBeTruthy();
});
it('exposes failure and retry rather than presenting a negative finding', () => {
  setup(null, { status: 'failed' });
  expect(screen.getByText('source_unavailable')).toBeTruthy();
  expect(
    screen
      .getByRole('button', { name: 'Retry research' })
      .hasAttribute('disabled'),
  ).toBe(false);
  expect(screen.queryByTestId('list-website-platforms')).toBeNull();
});
