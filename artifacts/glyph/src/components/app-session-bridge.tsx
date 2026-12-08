import { useEffect, useRef } from 'react';
import { useClerk } from '@clerk/react';
import { useQueryClient } from '@tanstack/react-query';
import { sessionHealth } from '@/lib/session-health';

export function AppSessionBridge() {
  const { addListener } = useClerk();
  const queryClient = useQueryClient();
  const previousUserId = useRef<string | null | undefined>(undefined);
  const previousSessionId = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = addListener(({ user, session }) => {
      const userId = user?.id ?? null;
      const sessionId = session?.id ?? null;

      if (previousSessionId.current !== sessionId) sessionHealth.reset();
      previousSessionId.current = sessionId;

      if (
        previousUserId.current !== undefined &&
        previousUserId.current !== userId
      ) {
        queryClient.clear();
      }
      previousUserId.current = userId;
    });
    return unsubscribe;
  }, [addListener, queryClient]);

  return null;
}
