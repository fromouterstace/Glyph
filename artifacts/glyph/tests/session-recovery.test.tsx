import { afterEach, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { createAppQueryClient } from '@/lib/query-client';
import { sessionHealth } from '@/lib/session-health';
import { SessionRecoveryNotice } from '@/components/session-recovery-notice';
import { usePoll, useSession } from '@/lib/glyph';

vi.mock('@clerk/react', () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: true }),
}));

afterEach(() => {
  cleanup();
  sessionHealth.reset();
});

function Draft() {
  const [body, setBody] = useState('');
  return (
    <input
      aria-label="Draft"
      value={body}
      onChange={(event) => setBody(event.target.value)}
    />
  );
}

function PollState() {
  const { isSignedIn } = useSession();
  return (
    <output data-testid="poll" data-signed-in={String(isSignedIn)}>
      {String(usePoll())}
    </output>
  );
}

function renderDraft() {
  const client = createAppQueryClient();
  client.setQueryData(['correspondence'], { message: 'existing' });
  render(
    <QueryClientProvider client={client}>
      <SessionRecoveryNotice />
      <Draft />
      <PollState />
    </QueryClientProvider>,
  );
  return client;
}

it('a real query rejection pauses reads without clearing drafts or cached correspondence', async () => {
  const client = renderDraft();
  expect(screen.getByTestId('poll').textContent).toBe('10000');
  fireEvent.change(screen.getByLabelText('Draft'), {
    target: { value: 'Unsaved work' },
  });
  let calls = 0;
  await act(async () => {
    await client
      .fetchQuery({
        queryKey: ['denied'],
        queryFn: async () => {
          calls++;
          throw { status: 401 };
        },
      })
      .catch(() => {});
  });
  expect(calls).toBe(1);
  expect(screen.getByTestId('poll').textContent).toBe('false');
  expect(screen.getByTestId('poll').getAttribute('data-signed-in')).toBe(
    'true',
  );
  expect(screen.getByRole('alert').textContent).toContain('polling is paused');
  expect((screen.getByLabelText('Draft') as HTMLInputElement).value).toBe(
    'Unsaved work',
  );
  expect(client.getQueryData(['correspondence'])).toEqual({
    message: 'existing',
  });
  fireEvent.click(screen.getByRole('button', { name: 'Retry connection' }));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByTestId('poll').textContent).toBe('10000');
  expect((screen.getByLabelText('Draft') as HTMLInputElement).value).toBe(
    'Unsaved work',
  );
  client.clear();
});

it('permission errors are not converted to expired sessions or automatically retried', async () => {
  const client = createAppQueryClient();
  let calls = 0;
  await client
    .fetchQuery({
      queryKey: ['forbidden'],
      queryFn: async () => {
        calls++;
        throw { status: 403 };
      },
    })
    .catch(() => {});
  expect(calls).toBe(1);
  expect(sessionHealth.getSnapshot()).toBe(false);
  client.clear();
});
