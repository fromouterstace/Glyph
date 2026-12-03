import { and, count, eq, inArray } from 'drizzle-orm';
import {
  glyphEvents,
  glyphMessages,
  glyphSequenceAttempts,
  glyphSequenceEnrollments,
  type SequenceSnapshotStep as SequenceStep,
} from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { ownSequence } from './sequences';

type Variant = 'A' | 'B';
type VariantStats = {
  assigned: number;
  sent: number;
  replies: number;
  messagesWithClicks: number;
  pixelLoads: number;
  messagesWithPixelLoads: number;
};
type ExperimentStats = {
  step: number;
  experimentId: string;
  startedAt: Date;
  current: boolean;
  variantA: VariantStats;
  variantB: VariantStats;
};
export const emptyVariant = (): VariantStats => ({
  assigned: 0,
  sent: 0,
  replies: 0,
  messagesWithClicks: 0,
  pixelLoads: 0,
  messagesWithPixelLoads: 0,
});

type Enrollment = {
  id: string;
  steps: SequenceStep[];
  createdAt: Date;
};
type Signal = {
  pixelLoads: number;
  pixel: boolean;
  click: boolean;
  reply: boolean;
};

function enrollmentVariant(step?: SequenceStep): Variant | null {
  return step?.experimentVariant === 'A' || step?.experimentVariant === 'B'
    ? step.experimentVariant
    : null;
}

function assignmentStats(
  enrollments: Enrollment[],
  currentSteps: SequenceStep[],
) {
  const experiments = new Map<string, ExperimentStats>();
  const steps = new Map<number, VariantStats>();
  currentSteps.forEach((_step, index) => steps.set(index, emptyVariant()));
  for (const enrollment of enrollments) {
    enrollment.steps.forEach((step, index) => {
      const metrics = steps.get(index) ?? emptyVariant();
      metrics.assigned++;
      steps.set(index, metrics);
      const variant = enrollmentVariant(step);
      if (!variant || !step.experimentId) return;
      const key = `${index}:${step.experimentId}`;
      const experiment = experiments.get(key) ?? {
        step: index + 1,
        experimentId: step.experimentId,
        startedAt: enrollment.createdAt,
        current: currentSteps.some(
          (current) => current.experimentId === step.experimentId,
        ),
        variantA: emptyVariant(),
        variantB: emptyVariant(),
      };
      if (enrollment.createdAt < experiment.startedAt)
        experiment.startedAt = enrollment.createdAt;
      experiment[variant === 'A' ? 'variantA' : 'variantB'].assigned++;
      experiments.set(key, experiment);
    });
  }
  return { experiments, steps };
}

export function collectSignals(
  events: {
    messageId: string;
    type: string;
    automated: boolean;
    total: number;
  }[],
) {
  const signals = new Map<string, Signal>();
  for (const event of events) {
    const signal = signals.get(event.messageId) ?? {
      pixelLoads: 0,
      pixel: false,
      click: false,
      reply: false,
    };
    if (event.type === 'open') {
      signal.pixel = true;
      signal.pixelLoads += event.total;
    } else if (event.type === 'click' && !event.automated) {
      signal.click = true;
    } else if (event.type === 'reply' && !event.automated) {
      signal.reply = true;
    }
    signals.set(event.messageId, signal);
  }
  return signals;
}

export function recordSent(stats: VariantStats, signal?: Signal) {
  stats.sent++;
  if (!signal) return;
  if (signal.reply) stats.replies++;
  if (signal.click) stats.messagesWithClicks++;
  stats.pixelLoads += signal.pixelLoads;
  if (signal.pixel) stats.messagesWithPixelLoads++;
}

export async function sequenceAnalytics(ownerId: string, sequenceId: string) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const sequence = await ownSequence(tx, ownerId, sequenceId);
    const enrollments: Enrollment[] = await tx
      .select({
        id: glyphSequenceEnrollments.id,
        steps: glyphSequenceEnrollments.steps,
        createdAt: glyphSequenceEnrollments.createdAt,
      })
      .from(glyphSequenceEnrollments)
      .where(
        and(
          eq(glyphSequenceEnrollments.ownerId, ownerId),
          eq(glyphSequenceEnrollments.sequenceId, sequenceId),
        ),
      );
    const byEnrollment = new Map(enrollments.map((row) => [row.id, row]));
    const { experiments, steps } = assignmentStats(enrollments, sequence.steps);
    const total = { ...emptyVariant(), assigned: enrollments.length };

    const attempts = enrollments.length
      ? await tx
          .select({
            enrollmentId: glyphSequenceAttempts.enrollmentId,
            step: glyphSequenceAttempts.step,
            messageId: glyphSequenceAttempts.messageId,
            status: glyphMessages.status,
          })
          .from(glyphSequenceAttempts)
          .innerJoin(
            glyphMessages,
            eq(glyphMessages.id, glyphSequenceAttempts.messageId),
          )
          .where(
            and(
              eq(glyphSequenceAttempts.ownerId, ownerId),
              eq(glyphMessages.ownerId, ownerId),
              inArray(
                glyphSequenceAttempts.enrollmentId,
                enrollments.map((row) => row.id),
              ),
            ),
          )
      : [];
    const messageIds = attempts.map((attempt) => attempt.messageId);
    const eventCounts = messageIds.length
      ? await tx
          .select({
            messageId: glyphEvents.messageId,
            type: glyphEvents.type,
            automated: glyphEvents.automated,
            total: count(),
          })
          .from(glyphEvents)
          .where(
            and(
              inArray(glyphEvents.messageId, messageIds),
              inArray(glyphEvents.type, ['open', 'click', 'reply']),
            ),
          )
          .groupBy(
            glyphEvents.messageId,
            glyphEvents.type,
            glyphEvents.automated,
          )
      : [];
    const signals = collectSignals(eventCounts);

    for (const attempt of attempts) {
      if (attempt.status !== 'sent') continue;
      const signal = signals.get(attempt.messageId);
      recordSent(total, signal);
      const stepMetrics = steps.get(attempt.step);
      if (stepMetrics) recordSent(stepMetrics, signal);
      const enrollment = byEnrollment.get(attempt.enrollmentId);
      const step = enrollment?.steps[attempt.step];
      const variant = enrollmentVariant(step);
      if (!step?.experimentId || !variant) continue;
      const experiment = experiments.get(
        `${attempt.step}:${step.experimentId}`,
      );
      if (!experiment) continue;
      const stats = experiment[variant === 'A' ? 'variantA' : 'variantB'];
      recordSent(stats, signal);
    }

    return {
      total,
      steps: [...steps]
        .sort(([a], [b]) => a - b)
        .map(([index, metrics]) => ({
          step: index + 1,
          metrics,
        })),
      experiments: [...experiments.values()]
        .sort(
          (a, b) =>
            a.step - b.step || a.startedAt.getTime() - b.startedAt.getTime(),
        )
        .map((experiment) => ({
          ...experiment,
          startedAt: experiment.startedAt.toISOString(),
        })),
    };
  });
}
