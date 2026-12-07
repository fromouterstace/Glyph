import type { Logger } from 'pino';

export type SequenceWorkerBatchSummary = {
  dueQueueTotal: number;
  dueCandidates: number;
  claimed: number;
  dispatchesCompleted: number;
  deferred: number;
  held: number;
  phaseCounts: Record<string, number>;
};

const HEARTBEAT_INTERVAL_MS = 5 * 60_000;
const NO_PROGRESS_WARNING_MS = 5 * 60_000;
const OVERDUE_RUN_WARNING_MS = 3 * 60_000;

export function createSequenceWorkerObserver(
  target: Pick<Logger, 'info' | 'warn'>,
) {
  let lastHeartbeatAt: number | undefined;
  let noProgressSince: number | undefined;
  let lastNoProgressWarningAt: number | undefined;
  let runStartedAt: number | undefined;
  let lastOverdueWarningAt: number | undefined;

  return {
    disabled(environment: string) {
      target.info(
        { worker: 'sequences', outcome: 'disabled_nonproduction', environment },
        'Sequence worker disabled outside production',
      );
    },

    started(intervalMs: number) {
      target.info(
        { worker: 'sequences', outcome: 'started', intervalMs },
        'Sequence worker started',
      );
    },

    runStarted(now: number) {
      runStartedAt = now;
      lastOverdueWarningAt = undefined;
    },

    overdue(now: number) {
      if (
        runStartedAt === undefined ||
        now - runStartedAt < OVERDUE_RUN_WARNING_MS ||
        (lastOverdueWarningAt !== undefined &&
          now - lastOverdueWarningAt < HEARTBEAT_INTERVAL_MS)
      )
        return;

      target.warn(
        {
          worker: 'sequences',
          outcome: 'run_overdue',
          durationMs: now - runStartedAt,
        },
        'Sequence worker batch is still running',
      );
      lastOverdueWarningAt = now;
    },

    batchFinished(
      summary: SequenceWorkerBatchSummary,
      durationMs: number,
      now: number,
    ) {
      if (summary.dueQueueTotal > 0 && summary.claimed === 0) {
        noProgressSince ??= now;
        if (
          now - noProgressSince >= NO_PROGRESS_WARNING_MS &&
          (lastNoProgressWarningAt === undefined ||
            now - lastNoProgressWarningAt >= NO_PROGRESS_WARNING_MS)
        ) {
          target.warn(
            {
              worker: 'sequences',
              outcome: 'due_queue_no_progress',
              dueQueueTotal: summary.dueQueueTotal,
              dueCandidates: summary.dueCandidates,
              minutesWithoutClaims: Math.floor(
                (now - noProgressSince) / 60_000,
              ),
              phaseCounts: summary.phaseCounts,
            },
            'Sequence due queue has not progressed',
          );
          lastNoProgressWarningAt = now;
        }
      } else {
        noProgressSince = undefined;
        lastNoProgressWarningAt = undefined;
      }

      if (
        lastHeartbeatAt === undefined ||
        now - lastHeartbeatAt >= HEARTBEAT_INTERVAL_MS
      ) {
        target.info(
          {
            worker: 'sequences',
            outcome:
              summary.dueQueueTotal === 0
                ? 'idle'
                : summary.claimed > 0
                  ? 'batch_processed'
                  : 'no_claims',
            ...summary,
            durationMs,
          },
          'Sequence worker heartbeat',
        );
        lastHeartbeatAt = now;
      }
      runStartedAt = undefined;
    },

    batchFailed(durationMs: number, now: number) {
      if (
        lastHeartbeatAt === undefined ||
        now - lastHeartbeatAt >= HEARTBEAT_INTERVAL_MS
      ) {
        target.info(
          {
            worker: 'sequences',
            outcome: 'batch_failed',
            durationMs,
          },
          'Sequence worker heartbeat',
        );
        lastHeartbeatAt = now;
      }
      runStartedAt = undefined;
    },

    stopped() {
      target.info(
        { worker: 'sequences', outcome: 'stopped' },
        'Sequence worker stopped',
      );
    },
  };
}
