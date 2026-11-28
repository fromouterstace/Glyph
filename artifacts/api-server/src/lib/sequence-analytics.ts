import { and, count, eq, inArray } from 'drizzle-orm';
import {
  glyphEvents,
  glyphMessages,
  glyphSequenceAttempts,
  glyphSequenceEnrollments,
  type SequenceStep,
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
const emptyVariant = (): VariantStats => ({
  assigned: 0,
  sent: 0,
  replies: 0,
  messagesWithClicks: 0,
  pixelLoads: 0,
  messagesWithPixelLoads: 0,
});

function enrollmentVariant(step?: SequenceStep): Variant | null {
  return step?.experimentVariant === 'A' || step?.experimentVariant === 'B'
    ? step.experimentVariant
    : null;
}

export async function sequenceAnalytics(ownerId: string, sequenceId: string) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const sequence = await ownSequence(tx, ownerId, sequenceId);
    const currentExperiments = new Map(
      sequence.steps.flatMap((step, index) =>
        step.experimentId ? [[index, step.experimentId] as const] : [],
      ),
    );
    const enrollments = await tx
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
    const experiments = new Map<string, ExperimentStats>();
    for (const enrollment of enrollments) {
      enrollment.steps.forEach((step, index) => {
        const variant = enrollmentVariant(step);
        if (!variant || !step.experimentId) return;
        const key = `${index}:${step.experimentId}`;
        let experiment = experiments.get(key);
        if (!experiment) {
          experiment = {
            step: index + 1,
            experimentId: step.experimentId,
            startedAt: enrollment.createdAt,
            current: currentExperiments.get(index) === step.experimentId,
            variantA: emptyVariant(),
            variantB: emptyVariant(),
          };
          experiments.set(key, experiment);
        } else if (enrollment.createdAt < experiment.startedAt) {
          experiment.startedAt = enrollment.createdAt;
        }
        experiment[variant === 'A' ? 'variantA' : 'variantB'].assigned++;
      });
    }
    if (!enrollments.length || !experiments.size)
      return { experiments: [] };

    const attempts = await tx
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
          inArray(
            glyphSequenceAttempts.enrollmentId,
            enrollments.map((row) => row.id),
          ),
        ),
      );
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
    const signals = new Map<
      string,
      { pixelLoads: number; pixel: boolean; click: boolean; reply: boolean }
    >();
    for (const event of eventCounts) {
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

    for (const attempt of attempts) {
      if (attempt.status !== 'sent') continue;
      const enrollment = byEnrollment.get(attempt.enrollmentId);
      const step = enrollment?.steps[attempt.step];
      const variant = enrollmentVariant(step);
      if (!step?.experimentId || !variant) continue;
      const experiment = experiments.get(
        `${attempt.step}:${step.experimentId}`,
      );
      if (!experiment) continue;
      const stats = experiment[variant === 'A' ? 'variantA' : 'variantB'];
      stats.sent++;
      const signal = signals.get(attempt.messageId);
      if (!signal) continue;
      if (signal.reply) stats.replies++;
      if (signal.click) stats.messagesWithClicks++;
      stats.pixelLoads += signal.pixelLoads;
      if (signal.pixel) stats.messagesWithPixelLoads++;
    }

    return {
      experiments: [...experiments.values()]
        .sort((a, b) => a.step - b.step || a.startedAt.getTime() - b.startedAt.getTime())
        .map((experiment) => ({
          ...experiment,
          startedAt: experiment.startedAt.toISOString(),
        })),
    };
  });
}
