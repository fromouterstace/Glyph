import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { OverviewStats } from '../src/components/dashboard-sections';
import { copyDefaults } from '../src/lib/dashboard-preferences';

vi.mock('@/components/bits', () => ({
  ErrorState: () => null,
  Stat: ({ label }: { label: string }) => (
    <div data-testid={`stat-${label}`}>{label}</div>
  ),
}));
vi.mock('@/lib/glyph', () => ({
  ago: () => 'just now',
  errorText: () => 'Request failed',
  pct: (value: number) => `${value}%`,
}));

it('renders selected overview cards in the saved order', () => {
  const metrics = copyDefaults().metrics;
  metrics.visible.clicks = false;
  metrics.order = [
    'trackedLinkRate',
    'sent',
    'pixelLoads',
    'clicks',
    'pixelLoadRate',
  ];
  const query = {
    data: {
      readOnly: false,
      totalSent: 2,
      totalOpens: 1,
      totalClicks: 0,
      openRate: 50,
      clickRate: 0,
      unreadCount: 1,
      daily: [],
    },
    isLoading: false,
    isError: false,
    error: null,
    refetch: () => {},
  } as Parameters<typeof OverviewStats>[0]['query'];

  render(<OverviewStats query={query} metrics={metrics} />);

  expect(screen.queryByTestId('stat-Click signals')).toBeNull();
  expect(
    Array.from(
      screen
        .getByTestId('overview-metrics')
        .querySelectorAll('[data-testid^="stat-"]'),
    ).map((card) => card.getAttribute('data-testid')),
  ).toEqual([
    'stat-Tracked-link rate',
    'stat-Sent',
    'stat-Pixel loads',
    'stat-Pixel-load rate',
  ]);
});
