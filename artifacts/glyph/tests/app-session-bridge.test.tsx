import { act, cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { AppSessionBridge } from '@/components/app-session-bridge';
import { sessionHealth } from '@/lib/session-health';

const state = vi.hoisted(() => ({
  listener: null as
    | ((value: {
        user?: { id: string } | null;
        session?: { id: string } | null;
      }) => void)
    | null,
  unsubscribe: vi.fn(),
}));

vi.mock('@clerk/react', () => ({
  useClerk: () => ({
    addListener: (
      listener: (value: {
        user?: { id: string } | null;
        session?: { id: string } | null;
      }) => void,
    ) => {
      state.listener = listener;
      return state.unsubscribe;
    },
  }),
}));

afterEach(() => {
  cleanup();
  state.listener = null;
  state.unsubscribe.mockClear();
  sessionHealth.reset();
});

it('clears account-scoped cache on user change and resets session health on session change', () => {
  const client = new QueryClient();
  const view = render(
    <QueryClientProvider client={client}>
      <AppSessionBridge />
    </QueryClientProvider>,
  );
  expect(state.listener).toBeTypeOf('function');

  act(() => {
    state.listener?.({
      user: { id: 'owner-a' },
      session: { id: 'session-a' },
    });
  });
  client.setQueryData(['private', 'record'], { value: 'owner-a' });
  sessionHealth.reject({ status: 401 });
  expect(sessionHealth.getSnapshot()).toBe(true);

  act(() => {
    state.listener?.({
      user: { id: 'owner-b' },
      session: { id: 'session-b' },
    });
  });

  expect(client.getQueryData(['private', 'record'])).toBeUndefined();
  expect(sessionHealth.getSnapshot()).toBe(false);

  client.setQueryData(['private', 'record'], { value: 'owner-b' });
  sessionHealth.reject({ status: 401 });
  act(() => {
    state.listener?.({
      user: { id: 'owner-b' },
      session: { id: 'session-c' },
    });
  });
  expect(client.getQueryData(['private', 'record'])).toEqual({
    value: 'owner-b',
  });
  expect(sessionHealth.getSnapshot()).toBe(false);

  view.unmount();
  expect(state.unsubscribe).toHaveBeenCalledOnce();
  client.clear();
});
