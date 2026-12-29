import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { EngagementAnalysis } from '@/components/engagement-analysis';

const report = vi.hoisted(() => ({
  metrics: {
    rawOpenRate: 1,
    uniqueOpenRate: 0.5,
    estimatedHumanOpenRate: 0.25,
    clickThroughRate: 0,
    replyRate: 0,
    totalPixelRequests: 4,
    likelyAutomatedOpens: 1,
    privacyProxyOpens: 1,
    securityScannerOpens: 0,
    senderSelfOpens: 0,
    unclassifiedOpens: 1,
  },
  campaigns: [],
  providers: [],
  partial: false,
  events: [
    {
      eventId: 'e1',
      subject: 'Proposal',
      eventType: 'open',
      timestamp: '2026-12-29T00:00:00.000Z',
      classification: 'PRIVACY_PROXY',
      confidence: 80,
      reasons: ['Mail provider image proxy'],
      campaign: null,
      contact: null,
      asn: 15169,
      networkProvider: 'Google',
      networkType: 'image_proxy',
      isProxy: true,
      isBot: false,
      isInternal: false,
      elapsedSecondsSinceSend: 90,
      duplicate: false,
      version: 1,
      hasRawDetails: false,
    },
  ],
}));

vi.mock('@workspace/api-client-react', () => ({
  getGetEngagementReportQueryKey: () => ['engagement'],
  useGetEngagementReport: () => ({ data: report }),
  useRevealTrackingEvent: () => ({ mutate: vi.fn() }),
}));
vi.mock('@/components/engagement-privacy', () => ({
  EngagementPrivacy: () => null,
}));

test('labels estimates and explains each classification', () => {
  render(<EngagementAnalysis />);
  expect(screen.getByText('Estimated human open rate')).toBeTruthy();
  expect(screen.getByText(/not proof that a person read/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Proposal/ }));
  expect(screen.getByTestId('panel-engagement-event').textContent).toContain(
    'Mail provider image proxy',
  );
});
