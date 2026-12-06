import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'wouter';
import { Layers, Plus } from 'lucide-react';
import {
  getGetSequenceAnalyticsQueryKey,
  getGetSequenceQueryKey,
  getListContactsQueryKey,
  getListIndividualSequencesQueryKey,
  getListSequenceGroupsQueryKey,
  getListSequencesQueryKey,
  importIndividualDrafts,
  useCreateSequence,
  useEnrollSalesforceLeads,
  useListSequenceGroups,
  useListSequences,
  useUpdateSequence,
  type SequenceGroup,
  type SequenceStepInput,
} from '@workspace/api-client-react';
import { EmptyState, ErrorState, SectionHead } from '@/components/bits';
import { AutomationNotice } from '@/components/sequence-bits';
import { SequenceCreationWizard } from '@/components/sequence-creation-wizard';
import {
  DirectoryLoading,
  GroupRow,
  GroupsError,
  SequenceRow,
  splitDirectory,
} from '@/components/sequence-directory-rows';
import { SequenceGroupPicker } from '@/components/sequence-group-picker';
import { errorText } from '@/lib/glyph';
import {
  draftImportRequests,
  type DraftImportFile,
} from '@/lib/individual-draft-import';

function HeaderActions({
  grouping,
  onGroup,
  onCreate,
}: {
  grouping: boolean;
  onGroup: () => void;
  onCreate: () => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {!grouping && (
        <button
          onClick={onGroup}
          data-testid="button-new-group"
          className="inline-flex items-center gap-1.5 rounded-sm border border-border px-3 py-2 text-sm font-medium hover:border-foreground/40"
        >
          <Layers className="size-4" /> Group sequences
        </button>
      )}
      <Link
        href="/sequences/individual"
        data-testid="link-individual-sequences"
        className="inline-flex items-center rounded-sm border border-border px-3 py-2 text-sm font-medium hover:border-foreground/40"
      >
        Individual lead review
      </Link>
      <button
        onClick={onCreate}
        data-testid="button-new-sequence"
        className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
      >
        <Plus className="size-4" /> New sequence
      </button>
    </div>
  );
}

function SequenceDirectory({
  groups,
}: {
  groups: SequenceGroup[] | undefined;
}) {
  const q = useListSequences({
    query: { queryKey: getListSequencesQueryKey() },
  });
  if (q.isLoading) return <DirectoryLoading />;
  if (q.isError || !q.data)
    return (
      <div className="p-5">
        <ErrorState error={errorText(q.error)} onRetry={() => q.refetch()} />
      </div>
    );
  const dir = splitDirectory(q.data.sequences, groups);
  if (!dir.list.length && !dir.groups.length)
    return (
      <EmptyState
        title="No sequences yet"
        body="Write up to 12 steps, activate, then enroll contacts. Replies stop the sequence for that person."
      />
    );
  return (
    <ul className="divide-y divide-border">
      {dir.groups.map((g) => (
        <GroupRow key={g.id} g={g} />
      ))}
      {dir.list.map((s) => (
        <SequenceRow key={s.id} s={s} />
      ))}
    </ul>
  );
}

export default function SequencesPage() {
  const qc = useQueryClient();
  const gq = useListSequenceGroups({
    query: {
      queryKey: getListSequenceGroupsQueryKey(),
      refetchInterval: 30000,
    },
  });
  const [creating, setCreating] = useState(false);
  const [grouping, setGrouping] = useState(false);
  const [, go] = useLocation();
  const createSequence = useCreateSequence();
  const updateSequence = useUpdateSequence();
  const enrollLeads = useEnrollSalesforceLeads();
  const groups = gq.isSuccess ? gq.data?.groups : undefined;

  async function prepareGroup(input: {
    name: string;
    steps: SequenceStepInput[];
  }) {
    const sequence = await createSequence.mutateAsync({
      data: { name: input.name, steps: input.steps },
    });
    void qc.invalidateQueries({ queryKey: getListSequencesQueryKey() });
    return sequence.id;
  }

  async function enrollGroup(input: {
    sequenceId: string;
    organizationId: string;
    leadIds: string[];
  }) {
    await updateSequence.mutateAsync({
      id: input.sequenceId,
      data: { status: 'active' },
    });
    await enrollLeads.mutateAsync({
      data: {
        sequenceId: input.sequenceId,
        organizationId: input.organizationId,
        leadIds: input.leadIds,
        permissionConfirmed: true,
      },
    });
    void qc.invalidateQueries({
      queryKey: getGetSequenceQueryKey(input.sequenceId),
    });
    void qc.invalidateQueries({
      queryKey: getGetSequenceAnalyticsQueryKey(input.sequenceId),
    });
    void qc.invalidateQueries({ queryKey: getListContactsQueryKey() });
    void qc.invalidateQueries({ queryKey: getListSequencesQueryKey() });
  }

  async function stageIndividual(input: {
    name: string;
    file: DraftImportFile;
  }) {
    const requests = draftImportRequests(input.file, input.name);
    for (const request of requests) {
      await importIndividualDrafts(request);
    }
    void qc.invalidateQueries({
      queryKey: getListIndividualSequencesQueryKey(),
    });
  }

  return (
    <div className="rise space-y-6">
      <SectionHead
        kicker="Automatic follow-up from Gmail"
        title="Sequences"
        right={
          !creating && (
            <HeaderActions
              grouping={grouping}
              onGroup={() => setGrouping(true)}
              onCreate={() => setCreating(true)}
            />
          )
        }
      />
      <AutomationNotice />
      {creating && (
        <SequenceCreationWizard
          onCancel={() => setCreating(false)}
          onPrepareGroup={prepareGroup}
          onEnrollGroup={enrollGroup}
          onStageIndividual={stageIndividual}
        />
      )}
      {grouping && (
        <SequenceGroupPicker
          onDone={(g) => go(`/sequences/groups/${g.id}`)}
          onCancel={() => setGrouping(false)}
        />
      )}
      {gq.isError && (
        <GroupsError error={gq.error} onRetry={() => void gq.refetch()} />
      )}
      <div className="border border-border bg-card">
        <SequenceDirectory groups={groups} />
      </div>
    </div>
  );
}
