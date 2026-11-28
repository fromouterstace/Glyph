import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Router } from 'wouter';
import { memoryLocation } from 'wouter/memory-location';

vi.mock('@clerk/react', () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: true, sessionId: 's1' }),
  useClerk: () => ({ signOut: vi.fn() }),
  useUser: () => ({ user: { id: 'u1' } }),
}));
vi.mock('@/lib/glyph', () => ({
  basePath: '',
  usePoll: () => false,
  useSession: () => ({ isSignedIn: true }),
}));
vi.mock('@/components/label-import', () => ({
  LabelImportController: () => null,
}));
vi.mock('@workspace/api-client-react', async (orig) => ({
  ...(await orig<object>()),
  useGetOverview: () => ({ data: { readOnly: false, unreadCount: 0 } }),
  useListActivity: () => ({ data: undefined }),
  useGetSettings: () => ({ data: undefined }),
  useRecordSystemSession: () => ({ mutate: vi.fn() }),
}));
import { Shell } from '../src/components/shell';

afterEach(cleanup);

it('exposes Leads and Opportunities navigation and marks the active one', () => {
  const { hook } = memoryLocation({ path: '/opportunities' });
  render(
    <Router hook={hook}>
      <Shell>page</Shell>
    </Router>,
  );
  const leads = screen.getAllByTestId('link-nav-leads')[0];
  const opps = screen.getAllByTestId('link-nav-opportunities')[0];
  expect(leads.textContent).toBe('Leads');
  expect(opps.textContent).toBe('Opportunities');
  expect(leads.getAttribute('href')).toBe('/leads');
  expect(opps.getAttribute('href')).toBe('/opportunities');
  expect(opps.className).toContain('bg-sidebar-accent');
});

it('nests Gmail under Settings and marks both links active on Gmail', () => {
  const { hook } = memoryLocation({ path: '/gmail' });
  render(
    <Router hook={hook}>
      <Shell>page</Shell>
    </Router>,
  );
  const settingsGroup = screen.getAllByTestId('nav-group-settings')[0];
  const settingsLink = within(settingsGroup).getByTestId('link-nav-settings');
  const gmailLink = within(settingsGroup).getByTestId('link-nav-gmail');

  expect(settingsGroup.contains(gmailLink)).toBe(true);
  expect(settingsLink.getAttribute('href')).toBe('/settings');
  expect(gmailLink.getAttribute('href')).toBe('/gmail');
  expect(settingsLink.className).toContain('bg-sidebar-accent');
  expect(gmailLink.className).toContain('bg-sidebar-accent');
});
