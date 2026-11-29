import { useMemo, useState } from 'react';
import { useLocation, useSearch } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListSdrRunsQueryKey,
  getListSdrSkillsQueryKey,
  useListSdrRuns,
  useListSdrSkills,
  type SdrRun,
} from '@workspace/api-client-react';
import type { Draft } from '@/components/sdr-workspace';
import { useSession } from '@/lib/glyph';
import { isPending, SDR_POLL_MS } from '@/lib/sdr';

function useSdrQueries() {
  const { canRequest } = useSession();
  const skillsQ = useListSdrSkills({
    query: {
      enabled: canRequest,
      queryKey: getListSdrSkillsQueryKey(),
      staleTime: 300_000,
    },
  });
  const runsQ = useListSdrRuns({
    query: {
      enabled: canRequest,
      queryKey: getListSdrRunsQueryKey(),
      refetchInterval: SDR_POLL_MS,
    },
  });
  return { skillsQ, runsQ };
}

/** Composer state lives here, independent of polled query data. */
function useSdrDraft() {
  const [draft, setDraft] = useState<Draft>({
    skillId: 'sales:account-research',
    prompt: '',
    domain: '',
  });
  const [nonce, setNonce] = useState(0);
  const retryAsNew = (run: SdrRun) => {
    setNonce((n) => n + 1);
    setDraft({
      skillId: run.skillId,
      prompt: run.prompt,
      domain: run.companyDomain ?? '',
    });
  };
  return { draft, setDraft, nonce, retryAsNew };
}

export function useSdrWorkspace() {
  const qc = useQueryClient();
  const search = useSearch();
  const [, setLocation] = useLocation();
  const { skillsQ, runsQ } = useSdrQueries();
  const draftState = useSdrDraft();
  const skills = useMemo(() => skillsQ.data?.skills ?? [], [skillsQ.data]);
  const skillsById = useMemo(
    () => new Map(skills.map((s) => [s.id, s])),
    [skills],
  );
  const runs = useMemo(() => runsQ.data ?? [], [runsQ.data]);
  const refreshAll = () => {
    void qc.invalidateQueries({ queryKey: getListSdrRunsQueryKey() });
    void qc.invalidateQueries({ queryKey: getListSdrSkillsQueryKey() });
  };
  return {
    ...draftState,
    skillsQ,
    runsQ,
    skills,
    skillsById,
    runs,
    pending: runs.filter(isPending).length,
    selectedRun: new URLSearchParams(search).get('run'),
    openRun: (id: string) =>
      setLocation(`/anthropic-sdr?run=${encodeURIComponent(id)}`),
    refreshAll,
    fetching: runsQ.isFetching || skillsQ.isFetching,
  };
}
