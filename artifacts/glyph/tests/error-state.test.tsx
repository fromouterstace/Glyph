import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ErrorState } from '@/components/bits';

afterEach(cleanup);

it('reports a rejected retry instead of leaving an unhandled Promise', async () => {
  const onRetry = vi.fn(async () => {
    throw new Error('Retry failed safely');
  });
  render(<ErrorState error="Initial failure" onRetry={onRetry} />);
  fireEvent.click(screen.getByTestId('button-retry'));
  expect(await screen.findByText('Retry failed safely')).toBeTruthy();
  expect(onRetry).toHaveBeenCalledOnce();
  await waitFor(() =>
    expect(
      (screen.getByTestId('button-retry') as HTMLButtonElement).disabled,
    ).toBe(false),
  );
});

it('handles synchronous retry failures through the same error boundary', async () => {
  render(
    <ErrorState
      error="Initial failure"
      onRetry={() => {
        throw new Error('Sync retry failed');
      }}
    />,
  );
  fireEvent.click(screen.getByTestId('button-retry'));
  expect(await screen.findByText('Sync retry failed')).toBeTruthy();
});

it('prevents duplicate retries until the current retry settles', async () => {
  let finish!: () => void;
  const onRetry = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  render(<ErrorState error="Initial failure" onRetry={onRetry} />);
  fireEvent.click(screen.getByTestId('button-retry'));
  await waitFor(() => expect(onRetry).toHaveBeenCalledOnce());
  const button = screen.getByTestId('button-retry') as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.click(button);
  expect(onRetry).toHaveBeenCalledOnce();
  finish();
  await waitFor(() => expect(button.disabled).toBe(false));
});
