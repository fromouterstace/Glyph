/** In-memory only. Never stores tokens, identity values or editable data. */
export function createSessionHealth() {
  let rejected = false;
  const listeners = new Set<() => void>();
  const set = (value: boolean) => {
    if (rejected === value) return;
    rejected = value;
    listeners.forEach((listener) => listener());
  };
  return {
    getSnapshot: () => rejected,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    reject: (error: unknown) => {
      if ((error as { status?: number } | null)?.status === 401) set(true);
    },
    reset: () => set(false),
  };
}

export function retryRead(failures: number, error: unknown) {
  const status = (error as { status?: number } | null)?.status;
  return !(status && status >= 400 && status < 500) && failures < 1;
}

export const sessionHealth = createSessionHealth();
