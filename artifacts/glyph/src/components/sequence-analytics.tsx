import {
  useGetSequenceAnalytics,
  type SequenceVariantAnalytics,
} from '@workspace/api-client-react';
import type { GetSequence200 } from '@workspace/api-client-react';

function rate(value: number, sent: number) {
  return sent ? `${((value / sent) * 100).toFixed(1)}%` : '—';
}

function VariantRow({
  name,
  stats,
}: {
  name: string;
  stats: SequenceVariantAnalytics;
}) {
  return (
    <tr className="border-t border-border">
      <th scope="row" className="px-3 py-2 text-left font-semibold">
        {name}
      </th>
      <td className="px-3 py-2 text-right">{stats.assigned}</td>
      <td className="px-3 py-2 text-right">{stats.sent}</td>
      <td className="px-3 py-2 text-right">
        {stats.replies}{' '}
        <span className="text-muted-foreground">
          ({rate(stats.replies, stats.sent)})
        </span>
      </td>
      <td className="px-3 py-2 text-right">
        {stats.messagesWithClicks}{' '}
        <span className="text-muted-foreground">
          ({rate(stats.messagesWithClicks, stats.sent)})
        </span>
      </td>
      <td className="px-3 py-2 text-right">
        {stats.pixelLoads} loads · {stats.messagesWithPixelLoads} messages
      </td>
    </tr>
  );
}

function MetricsTable({
  rows,
}: {
  rows: { name: string; stats: SequenceVariantAnalytics }[];
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[700px] text-xs">
        <thead>
          <tr className="text-muted-foreground">
            <th scope="col" className="px-3 py-2 text-left">
              Scope
            </th>
            <th scope="col" className="px-3 py-2 text-right">
              Assigned
            </th>
            <th scope="col" className="px-3 py-2 text-right">
              Sent
            </th>
            <th scope="col" className="px-3 py-2 text-right">
              Messages with replies
            </th>
            <th scope="col" className="px-3 py-2 text-right">
              Messages with clicks
            </th>
            <th scope="col" className="px-3 py-2 text-right">
              Pixel loads (approx.)
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <VariantRow key={row.name} {...row} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SequenceAnalytics({
  sequenceId,
  sequence,
}: {
  sequenceId: string;
  sequence: GetSequence200['sequence'];
}) {
  const query = useGetSequenceAnalytics(sequenceId, {
    query: {
      enabled: sequence.canEdit !== false,
      retry: false,
      refetchInterval: 30_000,
    },
  });
  if (sequence.canEdit === false) return null;

  return (
    <section
      className="space-y-3 border border-border bg-card p-4"
      aria-label="Sequence analytics"
      data-testid="sequence-analytics"
    >
      <div>
        <h2 className="font-display text-xl font-bold">Sequence analytics</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          New recipients are balanced between A and B at enrollment within each
          sequence test version, keeping their variant for every step. Previous
          enrollments keep their original assignments. Sent means Gmail
          confirmed the send, not delivery. Replies and click counts are
          message-level signals; pixel loads are approximate and can include
          privacy proxies or scanners. Results are descriptive only—Glyph does
          not declare or roll out a winner automatically.
        </p>
      </div>
      {query.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading sequence results…
        </p>
      )}
      {query.isError && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          <span>Could not load sequence results.</span>
          <button
            type="button"
            className="underline"
            onClick={() => void query.refetch()}
          >
            Retry
          </button>
        </div>
      )}
      {query.data && (
        <MetricsTable
          rows={[
            { name: 'Entire sequence', stats: query.data.total },
            ...query.data.steps.map(({ step, metrics }) => ({
              name: `Step ${step}`,
              stats: metrics,
            })),
          ]}
        />
      )}
      <p className="text-xs text-muted-foreground">
        Assigned counts enrollments. Each step can send one message per
        enrollment; entire-sequence totals count messages across all steps.
        Known automated clicks and replies are excluded. Unrecognized automation
        can still affect results. Rates use sent messages as the denominator.
      </p>
      {!query.isPending &&
        !query.isError &&
        !query.data?.experiments.length && (
          <p className="text-sm text-muted-foreground">
            {sequence.steps.some((step) => step.experimentId)
              ? 'This test will appear here after the first enrollment.'
              : 'Enable A/B test entire sequence to compare copy for new enrollments.'}
          </p>
        )}
      {query.data?.experiments.map((experiment, index) => (
        <article
          key={`${experiment.step}/${experiment.experimentId}`}
          className="space-y-2 border-t border-border pt-3"
        >
          <h3 className="font-semibold">
            Step {experiment.step} ·{' '}
            {experiment.current ? 'Current copy test' : 'Previous copy test'}
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              Started {new Date(experiment.startedAt).toLocaleDateString()}
              {!experiment.current && ` · Version ${index + 1}`}
            </span>
          </h3>
          <MetricsTable
            rows={[
              { name: 'Variant A', stats: experiment.variantA },
              { name: 'Variant B', stats: experiment.variantB },
            ]}
          />
        </article>
      ))}
    </section>
  );
}
