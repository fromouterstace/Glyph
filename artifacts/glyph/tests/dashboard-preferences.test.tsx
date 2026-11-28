import { expect, it } from 'vitest';
import {
  copyDefaults,
  dashboardPreferencesKey,
  readDashboardPreferences,
  writeDashboardPreferences,
  visibleDashboardSections,
  visibleOverviewMetrics,
  dashboardSectionLayout,
  type DashboardPreferences,
} from '../src/lib/dashboard-preferences';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, String(value)),
  };
}

it('loads and persists preferences separately for each signed-in user', () => {
  const storage = memoryStorage();
  const defaults = copyDefaults();
  const preferences: DashboardPreferences = {
    ...defaults,
    visible: { ...defaults.visible, activity: false },
    order: ['messages', 'overview', 'daily', 'activity'],
    layout: 'compact',
  };
  writeDashboardPreferences('user/one', preferences, storage);

  expect(dashboardPreferencesKey('user/one')).not.toBe(
    dashboardPreferencesKey('user-two'),
  );
  expect(readDashboardPreferences('user/one', storage)).toEqual(preferences);
  expect(readDashboardPreferences('user-two', storage)).toEqual(copyDefaults());
});

it('uses safe defaults for malformed preference values', () => {
  const storage = memoryStorage();
  storage.setItem(dashboardPreferencesKey('bad'), '{not json');
  storage.setItem(
    dashboardPreferencesKey('invalid'),
    JSON.stringify({
      visible: { overview: false },
      order: ['overview', 'overview'],
      layout: 'giant',
    }),
  );

  expect(readDashboardPreferences('bad', storage)).toEqual(copyDefaults());
  expect(readDashboardPreferences('invalid', storage)).toEqual(copyDefaults());
});

it('uses defaults when storage is unavailable', () => {
  const unavailable = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
  } as unknown as Storage;

  expect(readDashboardPreferences('private', unavailable)).toEqual(
    copyDefaults(),
  );
  expect(() =>
    writeDashboardPreferences('private', copyDefaults(), unavailable),
  ).not.toThrow();
});

it('filters hidden sections in the chosen order and creates fresh defaults', () => {
  const preferences = copyDefaults();
  preferences.visible.daily = false;
  preferences.order = ['activity', 'messages', 'overview', 'daily'];

  expect(visibleDashboardSections(preferences)).toEqual([
    'activity',
    'messages',
    'overview',
  ]);
  expect(copyDefaults()).toEqual({
    visible: { overview: true, daily: true, activity: true, messages: true },
    order: ['overview', 'daily', 'activity', 'messages'],
    metrics: {
      visible: {
        sent: true,
        pixelLoads: true,
        clicks: true,
        pixelLoadRate: true,
        trackedLinkRate: true,
      },
      order: [
        'sent',
        'pixelLoads',
        'clicks',
        'pixelLoadRate',
        'trackedLinkRate',
      ],
    },
    layout: 'balanced',
  });
});

it('filters overview metrics in their selected order', () => {
  const preferences = copyDefaults().metrics;
  preferences.visible.pixelLoads = false;
  preferences.order = [
    'trackedLinkRate',
    'sent',
    'pixelLoads',
    'clicks',
    'pixelLoadRate',
  ];

  expect(visibleOverviewMetrics(preferences)).toEqual([
    'trackedLinkRate',
    'sent',
    'clicks',
    'pixelLoadRate',
  ]);
});

it('maps arrangements to responsive section widths', () => {
  expect(dashboardSectionLayout('daily', 'balanced')).toBe('md:col-span-7');
  expect(dashboardSectionLayout('activity', 'balanced')).toBe('md:col-span-5');
  expect(dashboardSectionLayout('daily', 'balanced', false)).toBe(
    'md:col-span-12',
  );
  expect(dashboardSectionLayout('daily', 'wide')).toBe('md:col-span-12');
  expect(dashboardSectionLayout('activity', 'compact')).toBe('md:col-span-6');
  expect(dashboardSectionLayout('overview', 'compact')).toBe('md:col-span-12');
  expect(dashboardSectionLayout('messages', 'balanced')).toBe('md:col-span-12');
});
