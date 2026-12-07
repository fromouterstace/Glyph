import type {
  SequenceGroupDetail,
  SequenceVariantAnalytics,
} from '@workspace/api-client-react';
import { Link } from 'wouter';
import { stamp } from '@/lib/glyph';

const rate = (v: number, sent: number) =>
  sent ? `${((v / sent) * 100).toFixed(1)}%` : '-';

function Cells({ m }: { m: SequenceVariantAnalytics }) {
  return (
    <>
      <td className="px-3 py-2 text-right">{m.assigned}</td>
      <td className="px-3 py-2 text-right">{m.sent}</td>
      <td className="px-3 py-2 text-right">
        {m.replies}{' '}
        <span className="text-muted-foreground">
          ({rate(m.replies, m.sent)})
        </span>
      </td>
      <td className="px-3 py-2 text-right">
        {m.messagesWithClicks}{' '}
        <span className="text-muted-foreground">
          ({rate(m.messagesWithClicks, m.sent)})
        </span>
      </td>
      <td className="px-3 py-2 text-right">
        {m.pixelLoads} loads · {m.messagesWithPixelLoads} msgs
      </td>
    </>
  );
}

function Head({ first }: { first: string }) {
  return (
    <thead>
      <tr className="text-muted-foreground">
        <th scope="col" className="px-3 py-2 text-left">
          {first}
        </th>
        <th scope="col" className="px-3 py-2 text-right">
          Enrollments
        </th>
        <th scope="col" className="px-3 py-2 text-right">
          Sent
        </th>
        <th scope="col" className="px-3 py-2 text-right">
          Messages with replies
        </th>
        <th scope="col" className="px-3 py-2 text-right">
          Messages with clicks (approx.)
        </th>
        <th scope="col" className="px-3 py-2 text-right">
          Pixel loads
        </th>
      </tr>
    </thead>
  );
}

export function SequenceGroupResults({
  detail,
}: {
  detail: SequenceGroupDetail;
}) {
  const statuses = Object.entries(detail.statusCounts);
  const hasUnfinished =
    (detail.statusCounts.active ?? 0) +
      (detail.statusCounts.paused ?? 0) +
      (detail.statusCounts.processing ?? 0) >
    0;
  return (
    <div className="space-y-6">
      <section
        className="space-y-3 border border-border bg-card p-4"
        data-testid="group-totals"
      >
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 className="font-display text-xl font-bold">Combined results</h2>
          <span
            className="font-mono text-[11px] text-muted-foreground"
            data-testid="text-group-status-counts"
          >
            {statuses
              .map(([k, v]) => `${v} ${k.replace('_', ' ')}`)
              .join(' / ') || 'no enrollments'}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] font-mono text-xs">
            <Head first="Scope" />
            <tbody>
              <tr className="border-t border-border">
                <th scope="row" className="px-3 py-2 text-left font-semibold">
                  All sequences
                </th>
                <Cells m={detail.total} />
              </tr>
              {detail.steps.map((s) => (
                <tr key={s.step} className="border-t border-border">
                  <th scope="row" className="px-3 py-2 text-left font-semibold">
                    Step {s.step}
                  </th>
                  <Cells m={s.metrics} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">
          Sent means Gmail confirmed the send. Pixel loads count image requests,
          not people reading; privacy proxies and scanners can load pixels.
          Clicks are approximate and may include link scanners. Rates use sent
          messages as the denominator.
        </p>
      </section>
      <section className="space-y-3">
        <h2 className="font-display text-xl font-bold">Lead progress</h2>
        <p className="text-xs text-muted-foreground">
          {hasUnfinished
            ? 'Use the group controls above to start or stop eligible member sequences.'
            : 'There are no active or paused member enrollments to control.'}{' '}
          Manage an individual sequence to control only its sending or resume
          one paused enrollment.
        </p>
        <div className="overflow-x-auto border border-border bg-card">
          {!detail.leads.length ? (
            <p
              className="p-4 text-sm text-muted-foreground"
              data-testid="state-leads-empty"
            >
              No enrollments in these sequences yet.
            </p>
          ) : (
            <table className="w-full min-w-[720px] text-xs">
              <thead>
                <tr className="text-muted-foreground">
                  <th scope="col" className="px-3 py-2 text-left">
                    Lead
                  </th>
                  <th scope="col" className="px-3 py-2 text-left">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-2 text-left">
                    Progress
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Sent
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Replies
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Click msgs
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Pixel loads
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Sequence
                  </th>
                </tr>
              </thead>
              <tbody>
                {detail.leads.map((l) => (
                  <tr
                    key={l.id}
                    className="border-t border-border"
                    data-testid={`row-group-lead-${l.id}`}
                  >
                    <td className="px-3 py-2">
                      <div className="font-medium">
                        {l.contactName || l.contactEmail}
                      </div>
                      <div className="font-mono text-[11px] text-muted-foreground">
                        {l.contactEmail}
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono uppercase text-[10px]">
                      {l.status.replace('_', ' ')}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span className="flex gap-0.5" aria-hidden>
                          {Array.from({ length: l.stepCount }).map((_, i) => (
                            <span
                              key={i}
                              className={`h-2 w-3 rounded-[1px] ${i < l.nextStep ? 'bg-primary' : 'bg-muted'}`}
                            />
                          ))}
                        </span>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {Math.min(l.nextStep, l.stepCount)}/{l.stepCount}
                          {l.status === 'active'
                            ? ` · next ${stamp(l.nextAt)}`
                            : ''}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {l.total.sent}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {l.total.replies}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {l.total.messagesWithClicks}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {l.total.pixelLoads}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <Link
                        href={`/sequences/${l.sequenceId}`}
                        data-testid={`link-manage-sequence-${l.sequenceId}`}
                        aria-label={`Manage sequence for ${l.contactName || l.contactEmail}`}
                        className="inline-flex rounded-sm border border-border px-2 py-1 text-[11px] font-medium hover:border-primary hover:text-primary"
                      >
                        Manage
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
