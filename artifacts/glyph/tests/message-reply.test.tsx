import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Message } from '@workspace/api-client-react';
import { useState } from 'react';

const state = vi.hoisted(() => ({
  create: vi.fn(),
  invalidate: vi.fn(),
  navigate: vi.fn(),
  signedIn: true,
  pending: false,
}));
vi.mock('@workspace/api-client-react', () => ({
  useCreateReplyDraft: () => ({
    mutateAsync: state.create,
    isPending: state.pending,
  }),
}));
vi.mock('@/lib/glyph', () => ({
  useSession: () => ({ isSignedIn: state.signedIn }),
  useInvalidateAll: () => state.invalidate,
  errorText: (error: Error) => error.message,
}));
vi.mock('wouter', () => ({
  useLocation: () => ['/emails/original', state.navigate],
}));
vi.mock('@/components/compose-dialog', () => ({
  ComposeDialog: ({
    open,
    message,
    onOpenChange,
  }: {
    open: boolean;
    message: Message | null;
    onOpenChange: (open: boolean) => void;
  }) =>
    open ? (
      <div data-testid="reply-composer">
        {message?.subject}
        <button onClick={() => onOpenChange(false)}>Close composer</button>
      </div>
    ) : null,
}));
import {
  MessageReplyActions,
  ReplyDraftComposer,
} from '../src/components/message-reply-actions';

const message = {
  id: 'original',
  subject: 'Original subject',
  status: 'sent',
  deliverySource: 'import',
} as Message;
function ReplyFixture({
  original = message,
  showOriginal = true,
}: {
  original?: Message;
  showOriginal?: boolean;
}) {
  const [draft, setDraft] = useState<Message | null>(null);
  return (
    <>
      {showOriginal && (
        <MessageReplyActions message={original} onDraft={setDraft} />
      )}
      <ReplyDraftComposer draft={draft} onDraftChange={setDraft} />
    </>
  );
}
afterEach(cleanup);
beforeEach(() => {
  state.create.mockReset();
  state.invalidate.mockReset();
  state.navigate.mockReset();
  state.signedIn = true;
  state.pending = false;
});

it.each([false, true])(
  'opens the rich composer using server-created replyAll=%s draft',
  async (replyAll) => {
    state.create.mockResolvedValue({
      ...message,
      id: 'draft',
      subject: 'Re: Original subject',
      isReply: true,
    });
    render(<ReplyFixture />);
    fireEvent.click(
      screen.getByTestId(`button-reply${replyAll ? '-all' : ''}-original`),
    );
    await waitFor(() =>
      expect(screen.getByTestId('reply-composer')).toBeTruthy(),
    );
    expect(state.create).toHaveBeenCalledWith({
      id: 'original',
      data: { replyAll },
    });
    expect(screen.getByText('Re: Original subject')).toBeTruthy();
    expect(state.invalidate).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByText('Close composer'));
    expect(state.navigate).toHaveBeenCalledWith('/emails/draft');
  },
);

it('reports failed preparation without opening a misleading new-message composer', async () => {
  state.create.mockRejectedValue(new Error('Original message unavailable'));
  render(<ReplyFixture />);
  fireEvent.click(screen.getByTestId('button-reply-original'));
  await waitFor(() =>
    expect(screen.getByRole('alert').textContent).toContain('unavailable'),
  );
  expect(screen.queryByTestId('reply-composer')).toBeNull();
  expect(state.navigate).not.toHaveBeenCalled();
});

it('disables both reply actions while preparation is pending', () => {
  state.pending = true;
  render(<ReplyFixture />);
  for (const mode of ['reply', 'reply-all']) {
    const button = screen.getByTestId(
      `button-${mode}-original`,
    ) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
  }
  expect(state.create).not.toHaveBeenCalled();
});

it('retains the open composer if polling removes its original entry', async () => {
  state.create.mockResolvedValue({ ...message, id: 'draft', isReply: true });
  const view = render(<ReplyFixture />);
  fireEvent.click(screen.getByTestId('button-reply-original'));
  await waitFor(() =>
    expect(screen.getByTestId('reply-composer')).toBeTruthy(),
  );
  view.rerender(<ReplyFixture showOriginal={false} />);
  expect(screen.queryByTestId('button-reply-original')).toBeNull();
  expect(screen.getByTestId('reply-composer')).toBeTruthy();
  expect(state.navigate).not.toHaveBeenCalled();
});

it('hides reply actions for unsent messages and signed-out viewers', () => {
  const view = render(
    <ReplyFixture original={{ ...message, status: 'draft' }} />,
  );
  expect(screen.queryByText('Reply')).toBeNull();
  state.signedIn = false;
  view.rerender(<ReplyFixture />);
  expect(screen.queryByText('Reply all')).toBeNull();
  expect(state.create).not.toHaveBeenCalled();
});
