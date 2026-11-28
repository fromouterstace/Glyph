import { useCallback, useEffect, useState } from 'react';
import {
  copyDefaults,
  readDashboardPreferences,
  writeDashboardPreferences,
  type DashboardPreferences,
} from '@/lib/dashboard-preferences';

type PreferenceSnapshot = {
  owner: string | undefined;
  preferences: DashboardPreferences;
};

export function useDashboardPreferences(userId?: string) {
  const [snapshot, setSnapshot] = useState<PreferenceSnapshot>(() => ({
    owner: userId,
    preferences: userId ? readDashboardPreferences(userId) : copyDefaults(),
  }));
  const preferences =
    snapshot.owner === userId
      ? snapshot.preferences
      : userId
        ? readDashboardPreferences(userId)
        : copyDefaults();

  useEffect(() => {
    if (userId && snapshot.owner === userId)
      writeDashboardPreferences(userId, snapshot.preferences);
  }, [snapshot, userId]);

  const update = useCallback(
    (next: DashboardPreferences) =>
      setSnapshot({ owner: userId, preferences: next }),
    [userId],
  );
  const reset = useCallback(() => update(copyDefaults()), [update]);

  return { preferences, update, reset };
}
