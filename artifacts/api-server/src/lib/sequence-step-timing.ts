/** Approved individual schedules are absolute. Legacy reusable templates retain
 * their relative delay. Invalid stored schedules must hold rather than fall back.
 */
export function sequenceStepDelay(
  step: { delayHours: number; scheduledAt?: string } | undefined,
  now = Date.now(),
) {
  if (step && 'scheduledAt' in step) {
    if (typeof step.scheduledAt !== 'string') return Number.NaN;
    return Math.max(60_000, Date.parse(step.scheduledAt) - now);
  }
  return Math.max(60_000, (step?.delayHours ?? 0) * 3_600_000);
}
