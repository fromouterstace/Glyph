export const MAX_SEQUENCE_SENDS_PER_ROLLING_DAY = 1500;

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

export function sequenceSendPacingDelay(
  dailyAttempts: number,
  recentAttempts: number,
  processingEnrollments: number,
) {
  if (dailyAttempts >= MAX_SEQUENCE_SENDS_PER_ROLLING_DAY) return HOUR_MS;
  if (recentAttempts > 0 || processingEnrollments > 0) return MINUTE_MS;
  return 0;
}
