import { ArrowDown, ArrowUp, RotateCcw } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type {
  DashboardMetric,
  DashboardLayout,
  DashboardPreferences,
  DashboardSection,
} from '@/lib/dashboard-preferences';

const sectionLabels: Record<DashboardSection, string> = {
  overview: 'Overview stats',
  daily: 'Daily signal',
  activity: 'Latest signals',
  messages: 'Recent messages',
};

const metricLabels: Record<DashboardMetric, string> = {
  sent: 'Sent',
  pixelLoads: 'Pixel loads',
  clicks: 'Click signals',
  pixelLoadRate: 'Pixel-load rate',
  trackedLinkRate: 'Tracked-link rate',
};

const layouts: {
  value: DashboardLayout;
  label: string;
  description: string;
}[] = [
  { value: 'balanced', label: 'Balanced', description: 'Daily + signals' },
  { value: 'wide', label: 'Full width', description: 'One card per row' },
  { value: 'compact', label: 'Compact', description: 'Two columns' },
];

type DashboardPreferencesDialogProps = {
  open: boolean;
  preferences: DashboardPreferences;
  onOpenChange: (open: boolean) => void;
  onChange: (preferences: DashboardPreferences) => void;
  onReset: () => void;
};

function moveSection(
  preferences: DashboardPreferences,
  index: number,
  direction: -1 | 1,
  onChange: (preferences: DashboardPreferences) => void,
) {
  const targetIndex = index + direction;
  if (targetIndex < 0 || targetIndex >= preferences.order.length) return;
  const order = [...preferences.order];
  [order[index], order[targetIndex]] = [order[targetIndex], order[index]];
  onChange({ ...preferences, order });
}

function moveMetric(
  preferences: DashboardPreferences,
  index: number,
  direction: -1 | 1,
  onChange: (preferences: DashboardPreferences) => void,
) {
  const targetIndex = index + direction;
  if (targetIndex < 0 || targetIndex >= preferences.metrics.order.length)
    return;
  const order = [...preferences.metrics.order];
  [order[index], order[targetIndex]] = [order[targetIndex], order[index]];
  onChange({
    ...preferences,
    metrics: { ...preferences.metrics, order },
  });
}

function ArrangementField({
  preferences,
  onChange,
}: Pick<DashboardPreferencesDialogProps, 'preferences' | 'onChange'>) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-sm font-semibold">Arrangement</legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {layouts.map(({ value, label, description }) => (
          <label
            key={value}
            className={`cursor-pointer border p-3 transition-colors focus-within:ring-2 focus-within:ring-ring ${preferences.layout === value ? 'border-primary bg-primary/[0.06]' : 'border-border hover:border-foreground/40'}`}
            data-testid={`option-dashboard-layout-${value}`}
          >
            <input
              type="radio"
              name="dashboard-layout"
              value={value}
              checked={preferences.layout === value}
              onChange={() => onChange({ ...preferences, layout: value })}
              className="sr-only"
              data-testid={`radio-dashboard-layout-${value}`}
            />
            <span className="block text-sm font-semibold">{label}</span>
            <span className="mt-1 block text-xs text-muted-foreground">
              {description}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function SectionPreferenceRow({
  section,
  index,
  preferences,
  onChange,
}: {
  section: DashboardSection;
  index: number;
  preferences: DashboardPreferences;
  onChange: (preferences: DashboardPreferences) => void;
}) {
  return (
    <div
      className="flex items-center gap-3 border border-border bg-card px-3 py-2"
      data-testid={`preference-row-${section}`}
    >
      <label className="flex min-w-0 flex-1 items-center gap-3 text-sm">
        <input
          type="checkbox"
          checked={preferences.visible[section]}
          onChange={(event) =>
            onChange({
              ...preferences,
              visible: {
                ...preferences.visible,
                [section]: event.target.checked,
              },
            })
          }
          data-testid={`checkbox-dashboard-${section}`}
          className="size-4 accent-[hsl(var(--primary))]"
        />
        <span>{sectionLabels[section]}</span>
      </label>
      <span className="font-mono text-[10px] text-muted-foreground">
        {String(index + 1).padStart(2, '0')}
      </span>
      <button
        type="button"
        aria-label={`Move ${sectionLabels[section]} up`}
        data-testid={`button-dashboard-${section}-up`}
        disabled={index === 0}
        onClick={() => moveSection(preferences, index, -1, onChange)}
        className="rounded-sm p-1.5 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-30"
      >
        <ArrowUp className="size-4" />
      </button>
      <button
        type="button"
        aria-label={`Move ${sectionLabels[section]} down`}
        data-testid={`button-dashboard-${section}-down`}
        disabled={index === preferences.order.length - 1}
        onClick={() => moveSection(preferences, index, 1, onChange)}
        className="rounded-sm p-1.5 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-30"
      >
        <ArrowDown className="size-4" />
      </button>
    </div>
  );
}

function SectionsField({
  preferences,
  onChange,
}: Pick<DashboardPreferencesDialogProps, 'preferences' | 'onChange'>) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-sm font-semibold">
        Sections{' '}
        <span className="font-normal text-muted-foreground">
          — show, hide, and arrange
        </span>
      </legend>
      {preferences.order.map((section, index) => (
        <SectionPreferenceRow
          key={section}
          section={section}
          index={index}
          preferences={preferences}
          onChange={onChange}
        />
      ))}
    </fieldset>
  );
}

function MetricPreferenceRow({
  metric,
  index,
  preferences,
  onChange,
}: {
  metric: DashboardMetric;
  index: number;
  preferences: DashboardPreferences;
  onChange: (preferences: DashboardPreferences) => void;
}) {
  return (
    <div
      className="flex items-center gap-3 border border-border bg-card px-3 py-2"
      data-testid={`preference-metric-row-${metric}`}
    >
      <label className="flex min-w-0 flex-1 items-center gap-3 text-sm">
        <input
          type="checkbox"
          checked={preferences.metrics.visible[metric]}
          onChange={(event) =>
            onChange({
              ...preferences,
              metrics: {
                ...preferences.metrics,
                visible: {
                  ...preferences.metrics.visible,
                  [metric]: event.target.checked,
                },
              },
            })
          }
          data-testid={`checkbox-dashboard-metric-${metric}`}
          className="size-4 accent-[hsl(var(--primary))]"
        />
        <span>{metricLabels[metric]}</span>
      </label>
      <span className="font-mono text-[10px] text-muted-foreground">
        {String(index + 1).padStart(2, '0')}
      </span>
      <button
        type="button"
        aria-label={`Move ${metricLabels[metric]} up`}
        data-testid={`button-dashboard-metric-${metric}-up`}
        disabled={index === 0}
        onClick={() => moveMetric(preferences, index, -1, onChange)}
        className="rounded-sm p-1.5 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-30"
      >
        <ArrowUp className="size-4" />
      </button>
      <button
        type="button"
        aria-label={`Move ${metricLabels[metric]} down`}
        data-testid={`button-dashboard-metric-${metric}-down`}
        disabled={index === preferences.metrics.order.length - 1}
        onClick={() => moveMetric(preferences, index, 1, onChange)}
        className="rounded-sm p-1.5 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-30"
      >
        <ArrowDown className="size-4" />
      </button>
    </div>
  );
}

function MetricsField({
  preferences,
  onChange,
}: Pick<DashboardPreferencesDialogProps, 'preferences' | 'onChange'>) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-sm font-semibold">
        Overview cards{' '}
        <span className="font-normal text-muted-foreground">
          — show, hide, and arrange
        </span>
      </legend>
      {preferences.metrics.order.map((metric, index) => (
        <MetricPreferenceRow
          key={metric}
          metric={metric}
          index={index}
          preferences={preferences}
          onChange={onChange}
        />
      ))}
    </fieldset>
  );
}

function PreferenceActions({
  onReset,
  onOpenChange,
}: Pick<DashboardPreferencesDialogProps, 'onReset' | 'onOpenChange'>) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
      <button
        type="button"
        data-testid="button-reset-dashboard-preferences"
        onClick={onReset}
        className="inline-flex items-center gap-2 rounded-sm px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <RotateCcw className="size-4" /> Reset to defaults
      </button>
      <button
        type="button"
        data-testid="button-done-dashboard-preferences"
        onClick={() => onOpenChange(false)}
        className="rounded-sm bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
      >
        Done
      </button>
    </div>
  );
}

export function DashboardPreferencesDialog({
  open,
  preferences,
  onOpenChange,
  onChange,
  onReset,
}: DashboardPreferencesDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="dialog-dashboard-preferences"
        className="max-h-[90dvh] max-w-xl overflow-y-auto rounded-sm border-border bg-background"
      >
        <DialogHeader>
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-primary">
            Your workspace
          </p>
          <DialogTitle className="font-display text-2xl font-bold">
            Shape your dashboard
          </DialogTitle>
          <DialogDescription>
            Display choices are saved in this browser for your Glyph account.
            Signal data and tracking are never changed.
          </DialogDescription>
        </DialogHeader>
        <ArrangementField preferences={preferences} onChange={onChange} />
        <MetricsField preferences={preferences} onChange={onChange} />
        <SectionsField preferences={preferences} onChange={onChange} />
        <PreferenceActions onReset={onReset} onOpenChange={onOpenChange} />
      </DialogContent>
    </Dialog>
  );
}
