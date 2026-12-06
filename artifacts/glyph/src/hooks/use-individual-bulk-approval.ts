import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  approveCandidateSnapshot,
  loadApprovalCandidates,
  type ApprovalCandidate,
  type BulkApprovalResult,
} from '@/lib/individual-bulk-approval';
import { errorText } from '@/lib/glyph';
import { sessionHealth } from '@/lib/session-health';

export function useIndividualBulkApproval() {
  const cache = useQueryClient();
  const [candidates, setCandidates] = useState<ApprovalCandidate[] | null>(
    null,
  );
  const [busy, setBusy] = useState<'loading' | 'approving' | null>(null);
  const [consent, setConsent] = useState(false);
  const [completed, setCompleted] = useState(0);
  const [result, setResult] = useState<BulkApprovalResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const running = useRef(false);
  const stopped = useRef(false);
  const mounted = useRef(true);
  const read = useRef<AbortController | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopped.current = true;
      read.current?.abort();
    };
  }, []);

  async function prepare() {
    if (running.current) return;
    running.current = true;
    read.current = new AbortController();
    setBusy('loading');
    setProblem(null);
    setResult(null);
    setCandidates(null);
    setConsent(false);
    try {
      const rows = await loadApprovalCandidates(read.current.signal);
      if (mounted.current) setCandidates(rows);
    } catch (error) {
      sessionHealth.reject(error);
      if (mounted.current) setProblem(errorText(error));
    } finally {
      running.current = false;
      if (mounted.current) setBusy(null);
    }
  }

  async function approve() {
    if (running.current || !consent || !candidates?.length) return;
    running.current = true;
    stopped.current = false;
    setBusy('approving');
    setCompleted(0);
    const outcome = await approveCandidateSnapshot(
      candidates,
      () => stopped.current,
      (count) => {
        if (mounted.current) setCompleted(count);
      },
    );
    outcome.failures.forEach(({ error }) => sessionHealth.reject(error));
    running.current = false;
    if (mounted.current) {
      setResult(outcome);
      setConsent(false);
      setCandidates(null);
      setBusy(null);
    }
    await cache.invalidateQueries({
      predicate: ({ queryKey }) =>
        typeof queryKey[0] === 'string' &&
        /^\/api\/glyph\/(?:individual-sequences|sequences|sequence-groups|contacts)(?:\/|$)/.test(
          queryKey[0],
        ),
    });
  }

  return {
    candidates,
    busy,
    consent,
    setConsent,
    completed,
    result,
    problem,
    prepare,
    approve,
    cancel: () => {
      setCandidates(null);
      setConsent(false);
    },
    stop: () => {
      stopped.current = true;
    },
  };
}
