import { Fragment, useState } from 'react';
import {
  getGetEngagementReportQueryKey,
  useGetEngagementReport,
  type EngagementMetrics,
  type EngagementReport,
  type GetEngagementReportParams,
} from '@workspace/api-client-react';
import {
  CLASS_LABELS,
  EngagementEventDetails,
} from '@/components/engagement-event-details';
import { EngagementPrivacy } from '@/components/engagement-privacy';
import { Input } from '@/components/ui/input';
import { errorText } from '@/lib/glyph';

type Key = keyof GetEngagementReportParams;
type Change = (key: Key, value: string) => void;

const percent = (value: number) => `${Math.round(value * 100)}%`;

const METRICS: Array<[keyof EngagementMetrics, string, boolean]> = [
  ['rawOpenRate', 'Raw open rate', true],
  ['uniqueOpenRate', 'Unique open rate', true],
  ['estimatedHumanOpenRate', 'Estimated human open rate', true],
  ['clickThroughRate', 'Click-through rate', true],
  ['replyRate', 'Reply rate', true],
  ['totalPixelRequests', 'Pixel requests', false],
  ['likelyAutomatedOpens', 'Likely automated opens', false],
  ['privacyProxyOpens', 'Privacy proxy opens', false],
  ['securityScannerOpens', 'Security scanner opens', false],
  ['senderSelfOpens', 'Sender self-opens', false],
  ['unclassifiedOpens', 'Unclassified opens', false],
];

function Select(props: {
  label: string;
  value: string;
  options: Array<[string, string]>;
  onChange: (value: string) => void;
}) {
  return (
    <label className="text-xs">
      {props.label}
      <select
        className="h-9 w-full border border-input bg-background px-2 text-sm"
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      >
        <option value="">All</option>
        {props.options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}

function Filters(props: {
  values: Partial<Record<Key, string>>;
  report?: EngagementReport;
  change: Change;
}) {
  const { values, report, change } = props;
  const inputs: Array<[Key, string, string]> = [
    ['from', 'Sent from', 'date'],
    ['to', 'Sent to', 'date'],
    ['contact', 'Contact email', 'email'],
    ['minConfidence', 'Minimum confidence', 'number'],
  ];
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
      {inputs.map(([key, label, type]) => (
        <label key={key} className="text-xs">
          {label}
          <Input
            type={type}
            min={type === 'number' ? 0 : undefined}
            max={type === 'number' ? 100 : undefined}
            value={values[key] ?? ''}
            onChange={(event) => change(key, event.target.value)}
          />
        </label>
      ))}
      <Select
        label="Campaign"
        value={values.sequenceId ?? ''}
        options={(report?.campaigns ?? []).map((c) => [c.id, c.name])}
        onChange={(value) => change('sequenceId', value)}
      />
      <Select
        label="Network provider"
        value={values.provider ?? ''}
        options={(report?.providers ?? []).map((name) => [name, name])}
        onChange={(value) => change('provider', value)}
      />
      <Select
        label="Classification"
        value={values.classification ?? ''}
        options={Object.entries(CLASS_LABELS)}
        onChange={(value) => change('classification', value)}
      />
    </div>
  );
}

function Events({ report }: { report: EngagementReport }) {
  const [open, setOpen] = useState<string>();
  if (!report.events.length) return <p>No events match these filters.</p>;
  return (
    <div className="max-h-96 overflow-y-auto border border-border">
      {report.events.map((event) => (
        <Fragment key={event.eventId}>
          <button
            type="button"
            className="grid w-full grid-cols-2 gap-2 border-b border-border p-2 text-left text-sm md:grid-cols-4"
            aria-expanded={open === event.eventId}
            onClick={() =>
              setOpen(open === event.eventId ? undefined : event.eventId)
            }
          >
            <span>{new Date(event.timestamp).toLocaleString()}</span>
            <span className="truncate">{event.subject}</span>
            <span>{event.eventType}</span>
            <span>
              {CLASS_LABELS[event.classification]}
              {event.confidence === null ? '' : ` · ${event.confidence}`}
            </span>
          </button>
          {open === event.eventId && <EngagementEventDetails event={event} />}
        </Fragment>
      ))}
    </div>
  );
}

function Results({ report }: { report: EngagementReport }) {
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {METRICS.map(([key, label, isRate]) => (
          <div key={key} className="border border-border p-3">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-display text-xl font-bold">
              {isRate ? percent(report.metrics[key]) : report.metrics[key]}
            </dd>
          </div>
        ))}
      </dl>
      {report.partial && <p>Narrow the dates: only recent data is counted.</p>}
      <Events report={report} />
    </>
  );
}

export function EngagementAnalysis() {
  const [values, setValues] = useState<Partial<Record<Key, string>>>({});
  const params = Object.fromEntries(
    Object.entries(values).filter(([, value]) => value),
  ) as GetEngagementReportParams;
  const report = useGetEngagementReport(params, {
    query: { queryKey: getGetEngagementReportQueryKey(params) },
  });
  return (
    <section
      className="space-y-4 border border-border bg-card p-5"
      data-testid="section-engagement-analysis"
    >
      <div>
        <h2 className="font-display text-lg font-bold">Engagement analysis</h2>
        <p className="text-sm text-muted-foreground">
          Classifications are estimates, not proof that a person read an email.
        </p>
      </div>
      <Filters
        values={values}
        report={report.data}
        change={(key, value) =>
          setValues((current) => ({ ...current, [key]: value }))
        }
      />
      {report.isError && (
        <p className="text-destructive">{errorText(report.error)}</p>
      )}
      {report.isLoading && <p>Loading…</p>}
      {report.data && <Results report={report.data} />}
      <EngagementPrivacy />
    </section>
  );
}
