export const DASHBOARD_SECTIONS = [
  'overview',
  'daily',
  'activity',
  'messages',
] as const;
export const DASHBOARD_METRICS = [
  'sent',
  'pixelLoads',
  'clicks',
  'pixelLoadRate',
  'trackedLinkRate',
] as const;

export type DashboardSection = (typeof DASHBOARD_SECTIONS)[number];
export type DashboardMetric = (typeof DASHBOARD_METRICS)[number];
export type DashboardLayout = 'balanced' | 'wide' | 'compact';

export type DashboardPreferences = {
  visible: Record<DashboardSection, boolean>;
  order: DashboardSection[];
  metrics: {
    visible: Record<DashboardMetric, boolean>;
    order: DashboardMetric[];
  };
  layout: DashboardLayout;
};

export const DEFAULT_DASHBOARD_PREFERENCES: DashboardPreferences = {
  visible: { overview: true, daily: true, activity: true, messages: true },
  order: [...DASHBOARD_SECTIONS],
  metrics: {
    visible: {
      sent: true,
      pixelLoads: true,
      clicks: true,
      pixelLoadRate: true,
      trackedLinkRate: true,
    },
    order: [...DASHBOARD_METRICS],
  },
  layout: 'balanced',
};

export function dashboardPreferencesKey(userId: string): string {
  return `glyph:dashboard-preferences:v1:${encodeURIComponent(userId)}`;
}

function hasExactItems<T extends string>(
  value: unknown,
  allowed: readonly T[],
): value is T[] {
  return (
    Array.isArray(value) &&
    value.length === allowed.length &&
    allowed.every((item) => value.includes(item)) &&
    new Set(value).size === allowed.length
  );
}

function hasBooleanValues(value: unknown, keys: readonly string[]): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return keys.every((key) => typeof record[key] === 'boolean');
}

function hasValidMetrics(value: unknown): boolean {
  if (value === undefined) return true;
  if (!value || typeof value !== 'object') return false;
  const metrics = value as Record<string, unknown>;
  return (
    hasExactItems(metrics.order, DASHBOARD_METRICS) &&
    hasBooleanValues(metrics.visible, DASHBOARD_METRICS)
  );
}

function isDashboardLayout(value: unknown): value is DashboardLayout {
  return value === 'balanced' || value === 'wide' || value === 'compact';
}

export function validateDashboardPreferences(
  value: unknown,
): DashboardPreferences {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return copyDefaults();
  const candidate = value as Partial<DashboardPreferences>;
  const visible = candidate.visible;
  const order = candidate.order;
  const metrics = candidate.metrics;
  if (
    !hasExactItems(order, DASHBOARD_SECTIONS) ||
    !hasBooleanValues(visible, DASHBOARD_SECTIONS) ||
    !hasValidMetrics(metrics) ||
    !isDashboardLayout(candidate.layout)
  )
    return copyDefaults();
  return {
    visible: { ...visible } as Record<DashboardSection, boolean>,
    order: [...order],
    metrics: metrics
      ? {
          visible: {
            ...(metrics as DashboardPreferences['metrics']).visible,
          },
          order: [...(metrics as DashboardPreferences['metrics']).order],
        }
      : copyDefaults().metrics,
    layout: candidate.layout,
  };
}

export function readDashboardPreferences(
  userId: string,
  storage?: Storage,
): DashboardPreferences {
  try {
    const store = storage ?? window.localStorage;
    const raw = store.getItem(dashboardPreferencesKey(userId));
    return raw ? validateDashboardPreferences(JSON.parse(raw)) : copyDefaults();
  } catch {
    return copyDefaults();
  }
}

export function writeDashboardPreferences(
  userId: string,
  preferences: DashboardPreferences,
  storage?: Storage,
): void {
  try {
    const store = storage ?? window.localStorage;
    store.setItem(
      dashboardPreferencesKey(userId),
      JSON.stringify(validateDashboardPreferences(preferences)),
    );
  } catch {
    // Display preferences are optional; a blocked or full store must not break the dashboard.
  }
}

export function visibleDashboardSections(
  preferences: DashboardPreferences,
): DashboardSection[] {
  return preferences.order.filter((section) => preferences.visible[section]);
}

export function visibleOverviewMetrics(
  preferences: DashboardPreferences['metrics'],
): DashboardMetric[] {
  return preferences.order.filter((metric) => preferences.visible[metric]);
}

export function dashboardSectionLayout(
  section: DashboardSection,
  layout: DashboardLayout,
  balancedPairVisible = true,
): string {
  if (section === 'overview' || section === 'messages' || layout === 'wide')
    return 'md:col-span-12';
  if (layout === 'balanced' && !balancedPairVisible) return 'md:col-span-12';
  if (layout === 'compact') return 'md:col-span-6';
  return section === 'daily' ? 'md:col-span-7' : 'md:col-span-5';
}

export function copyDefaults(): DashboardPreferences {
  return {
    visible: { ...DEFAULT_DASHBOARD_PREFERENCES.visible },
    order: [...DEFAULT_DASHBOARD_PREFERENCES.order],
    metrics: {
      visible: { ...DEFAULT_DASHBOARD_PREFERENCES.metrics.visible },
      order: [...DEFAULT_DASHBOARD_PREFERENCES.metrics.order],
    },
    layout: DEFAULT_DASHBOARD_PREFERENCES.layout,
  };
}
