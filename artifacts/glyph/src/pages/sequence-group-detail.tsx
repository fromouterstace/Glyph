import { useState } from 'react';
import { Link, useParams } from 'wouter';
import { ArrowLeft } from 'lucide-react';
import {
  getGetSequenceGroupQueryKey,
  useGetSequenceGroup,
} from '@workspace/api-client-react';
import { ErrorState, SectionHead } from '@/components/bits';
import { SequenceGroupPicker } from '@/components/sequence-group-picker';
import { SequenceGroupResults } from '@/components/sequence-group-results';
import { SequenceCohortControls } from '@/components/sequence-cohort-controls';
import { errorText } from '@/lib/glyph';

export default function SequenceGroupPage() {
  const { id = '' } = useParams<{ id: string }>();
  return <SequenceGroupView key={id} id={id} />;
}

function SequenceGroupView({ id }: { id: string }) {
  const q = useGetSequenceGroup(id, {
    query: {
      queryKey: getGetSequenceGroupQueryKey(id),
      refetchInterval: 30000,
    },
  });
  const [editing, setEditing] = useState(false);
  const back = (
    <Link
      href="/sequences"
      data-testid="link-back-sequences"
      className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-3.5" /> Sequences
    </Link>
  );
  if (q.isLoading)
    return (
      <div className="space-y-4" data-testid="state-loading">
        <span className="block h-9 w-64 animate-pulse rounded-sm bg-muted" />
        <span className="block h-40 animate-pulse rounded-sm bg-muted" />
      </div>
    );
  if (!q.data)
    return (
      <div className="space-y-4">
        {back}
        <ErrorState error={errorText(q.error)} onRetry={() => q.refetch()} />
      </div>
    );
  const { group } = q.data;
  const isCohort = group.reportType === 'cohort';
  return (
    <div className="rise space-y-6">
      {back}
      <SectionHead
        kicker={`${isCohort ? 'Cohort report' : 'Reporting group'} · ${group.sequenceIds.length} sequences`}
        title={<span data-testid="text-group-name">{group.name}</span>}
        right={
          !isCohort &&
          !editing && (
            <button
              onClick={() => setEditing(true)}
              data-testid="button-edit-group"
              className="rounded-sm border border-border px-3 py-2 text-sm font-medium hover:border-foreground/40"
            >
              Rename or change members
            </button>
          )
        }
      />
      <p className="text-xs text-muted-foreground">
        Private to you.{' '}
        {isCohort
          ? 'Automatically includes the approved individual sequences from this cohort. Copy, schedules, enrollments and sending state are unchanged.'
          : 'Member sequences stay shared. This group combines reporting and can start or stop member sending; due emails may send automatically after Start.'}
        {q.isFetching ? ' Refreshing.' : ''}
      </p>
      {q.isError && (
        <div role="alert">
          <ErrorState
            error={`Could not refresh this group. Showing the last saved results. ${errorText(q.error)}`}
            onRetry={() => q.refetch()}
          />
        </div>
      )}
      <SequenceCohortControls
        group={group}
        statusCounts={q.data.statusCounts}
      />
      {!isCohort && editing && (
        <SequenceGroupPicker
          key={group.id}
          group={group}
          onDone={() => setEditing(false)}
          onCancel={() => setEditing(false)}
        />
      )}
      <SequenceGroupResults detail={q.data} />
      <details className="border border-border bg-card">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">
          Member sequences
        </summary>
        <ul className="divide-y divide-border">
          {group.sequenceIds.map((sid) => (
            <li key={sid}>
              <Link
                href={`/sequences/${sid}`}
                data-testid={`link-group-member-${sid}`}
                className="block px-4 py-2 font-mono text-xs hover:bg-secondary/60"
              >
                {(() => {
                  const l = q.data.leads.find((x) => x.sequenceId === sid);
                  return l
                    ? `${l.contactName || l.contactEmail} · ${l.contactEmail}`
                    : sid;
                })()}
              </Link>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
