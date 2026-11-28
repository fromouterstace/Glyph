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
        Variant {name}
      </th>
      <td className="px-3 py-2 text-right">{stats.assigned}</td>
      <td className="px-3 py-2 text-right">{stats.sent}</td>
      <td className="px-3 py-2 text-right">
        {stats.replies} <span className="text-muted-foreground">({rate(stats.replies, stats.sent)})</span>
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
  if (sequence.canEdit === false || (!query.data?.experiments.length && !sequence.steps.some((step) => step.experimentId)))
    return null;

  return (
    <section className="space-y-3 border border-border bg-card p-4" aria-label="Sequence A/B analytics" data-testid="sequence-analytics">
      <div>
        <h2 className="font-display text-xl font-bold">A/B test results</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Recipients are randomly assigned 50/50 at enrollment. Sent means
          Gmail confirmed the send, not delivery. Replies and click counts are
          message-level signals; pixel loads are approximate and can include
          privacy proxies or scanners. Results are descriptive only—Glyph does
          not declare or roll out a winner automatically.
        </p>
      </div>
      {query.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading experiment results…
        </p>
      )}
      {query.isError && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          <span>Could not load A/B test results.</span>
          <button
            type="button"
            className="underline"
            onClick={() => void query.refetch()}
          >
            Retry
          </button>
        </div>
      )}
      {!query.isPending && !query.isError && !query.data?.experiments.length && (
        <p className="text-sm text-muted-foreground">
          This test will appear here after the first enrollment.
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
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-xs">
              <thead>
                <tr className="text-muted-foreground">
                  <th scope="col" className="px-3 py-2 text-left">Copy</th>
                  <th scope="col" className="px-3 py-2 text-right">Assigned</th>
                  <th scope="col" className="px-3 py-2 text-right">Sent</th>
                  <th scope="col" className="px-3 py-2 text-right">Replies</th>
                  <th scope="col" className="px-3 py-2 text-right">Messages with clicks</th>
                  <th scope="col" className="px-3 py-2 text-right">Pixel loads (approx.)</th>
                </tr>
              </thead>
              <tbody>
                <VariantRow name="A" stats={experiment.variantA} />
                <VariantRow name="B" stats={experiment.variantB} />
              </tbody>
            </table>
          </div>
        </article>
      ))}
    </section>
  );
}
