import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Dashboard from '../src/pages/dashboard';
import { dashboardPreferencesKey } from '../src/lib/dashboard-preferences';

vi.mock('@/components/engagement-analysis', () => ({
  EngagementAnalysis: () => null,
}));
vi.mock('@clerk/react', () => ({
  useUser: () => ({ user: { id: 'clerk-user-a' } }),
}));
vi.mock('@/lib/glyph', () => ({
  ago: () => 'just now',
  errorText: () => 'Request failed',
  usePoll: () => false,
  useSession: () => ({ isSignedIn: true }),
}));
vi.mock('@workspace/api-client-react', () => import('./mocks/dashboard-api'));
vi.mock('@/components/dashboard-sections', () => ({
  ActivityPreview: () => <section>Latest signals</section>,
  ConnectionWarning: ({ signedIn }: { signedIn: boolean }) =>
    signedIn ? (
      <div data-testid="text-connection-warning">Connect Gmail</div>
    ) : null,
  OverviewStats: () => <div>Overview figures</div>,
}));
vi.mock('@/components/engagement', () => ({
  MessageEngagement: () => <span>Engagement</span>,
}));
vi.mock('@/components/bits', () => ({
  Avatar: () => <span>R</span>,
  Caveat: ({ children }: { children: React.ReactNode }) => (
    <aside data-testid="dashboard-caveat">{children}</aside>
  ),
  DailyBars: () => <div>Daily chart</div>,
  ReadOnlyTag: () => <span>Read-only</span>,
  EmptyState: () => <div>Empty</div>,
  ErrorState: () => <div>Error</div>,
  StatusPill: () => <span>Status</span>,
}));
vi.mock('@/components/gmail-sync', () => ({
  GMAIL_URL: 'https://mail.google.com',
  SyncGmailButton: () => <button>Sync Gmail</button>,
}));

function renderDashboard() {
  return render(<Dashboard />);
}

function openCustomizer() {
  fireEvent.click(screen.getByTestId('button-customize-dashboard'));
}

function readSavedPreferences() {
  return JSON.parse(
    localStorage.getItem(dashboardPreferencesKey('clerk-user-a')) ?? '{}',
  );
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('keeps existing Signals content and actions available', () => {
  renderDashboard();

  screen.getByTestId('text-connection-warning');
  screen.getByTestId('dashboard-caveat');
  screen.getByTestId('section-dashboard-overview');
  screen.getByTestId('section-dashboard-daily');
  screen.getByTestId('section-dashboard-activity');
  screen.getByTestId('section-dashboard-messages');
  screen.getByText('A thoughtful follow-up');
  screen.getByTestId('link-all-emails');
  screen.getByTestId('link-install-gmail');
  screen.getByTestId('link-open-gmail-hero');
});

it('saves visibility, ordering, and arrangement across dashboard reloads', async () => {
  const firstRender = renderDashboard();
  openCustomizer();
  fireEvent.click(screen.getByTestId('checkbox-dashboard-activity'));
  fireEvent.click(screen.getByTestId('radio-dashboard-layout-compact'));
  fireEvent.click(screen.getByTestId('button-dashboard-messages-up'));
  fireEvent.click(screen.getByTestId('checkbox-dashboard-metric-pixelLoads'));
  fireEvent.click(screen.getByTestId('button-dashboard-metric-clicks-up'));
  fireEvent.click(screen.getByTestId('button-done-dashboard-preferences'));

  await waitFor(() => {
    const saved = readSavedPreferences();
    expect(saved.layout).toBe('compact');
    expect(saved.visible.activity).toBe(false);
    expect(saved.order[2]).toBe('messages');
    expect(saved.metrics.visible.pixelLoads).toBe(false);
    expect(saved.metrics.order[1]).toBe('clicks');
  });
  firstRender.unmount();
  renderDashboard();

  openCustomizer();
  expect(
    (
      screen.getByTestId(
        'checkbox-dashboard-metric-pixelLoads',
      ) as HTMLInputElement
    ).checked,
  ).toBe(false);
  expect(
    screen
      .getByTestId('button-dashboard-metric-clicks-up')
      .closest('[data-testid^="preference-metric-row-"]')
      ?.getAttribute('data-testid'),
  ).toBe('preference-metric-row-clicks');

  expect(screen.queryByTestId('section-dashboard-activity')).toBeNull();
  expect(
    screen.getByTestId('dashboard-sections').getAttribute('data-layout'),
  ).toBe('compact');
  expect(
    Array.from(
      screen
        .getByTestId('dashboard-sections')
        .querySelectorAll('[data-testid^="section-dashboard-"]'),
    ).map((section) => section.getAttribute('data-testid')),
  ).toEqual([
    'section-dashboard-overview',
    'section-dashboard-daily',
    'section-dashboard-messages',
  ]);
});

it('restores all default sections and layout when reset is selected', () => {
  renderDashboard();
  openCustomizer();
  fireEvent.click(screen.getByTestId('checkbox-dashboard-activity'));
  fireEvent.click(screen.getByTestId('radio-dashboard-layout-compact'));
  fireEvent.click(screen.getByTestId('checkbox-dashboard-metric-clicks'));
  fireEvent.click(screen.getByTestId('button-reset-dashboard-preferences'));

  expect(
    (screen.getByTestId('checkbox-dashboard-activity') as HTMLInputElement)
      .checked,
  ).toBe(true);
  expect(
    (screen.getByTestId('radio-dashboard-layout-balanced') as HTMLInputElement)
      .checked,
  ).toBe(true);
  expect(
    (screen.getByTestId('checkbox-dashboard-metric-clicks') as HTMLInputElement)
      .checked,
  ).toBe(true);
  fireEvent.click(screen.getByTestId('button-done-dashboard-preferences'));
  screen.getByTestId('section-dashboard-activity');
});
