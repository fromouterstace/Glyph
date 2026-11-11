import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '@workspace/api-client-react';
import emailsSource from '../src/pages/emails.tsx?raw';

const hook = vi.fn();
const eventsHook = vi.fn();
vi.mock('@workspace/api-client-react', () => ({
  useGetMessageConversation: (...args: unknown[]) => hook(...args),
  getGetMessageConversationQueryKey: (id: string, offset: number) => [
    `/api/glyph/messages/${id}/conversation`,
    offset,
  ],
  useListMessageEvents: (...args: unknown[]) => eventsHook(...args),
  getListMessageEventsQueryKey: (id: string, offset: number) => [
    `/api/glyph/messages/${id}/events`,
    offset,
  ],
}));
vi.mock('@/lib/glyph', () => ({
  usePoll: () => false,
  errorText: (e: unknown) => String((e as Error)?.message ?? e),
  stamp: (iso: string) => iso,
  ago: (iso: string) => iso,
  initials: (name: string) => name.slice(0, 2),
}));
vi.mock('@/components/email-body', () => ({
  EmailBody: ({ message }: { message: Message }) => (
    <pre data-testid="text-body">{message.body}</pre>
  ),
}));
vi.mock('@/components/message-reply-actions', () => ({
  MessageReplyActions: ({
    message,
    onDraft,
  }: {
    message: Message;
    onDraft: (draft: Message) => void;
  }) => (
    <button onClick={() => onDraft({ ...message, id: 'reply-draft' })}>
      Reply fixture {message.id}
    </button>
  ),
  ReplyDraftComposer: ({ draft }: { draft: Message | null }) =>
    draft ? (
      <input aria-label="Reply fixture editor" defaultValue={draft.body} />
    ) : null,
}));
vi.mock('wouter', () => ({
  Link: ({
    href,
    children,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { ConversationTrail } from '../src/components/conversation-trail';
import {
  EmailListPanel,
  type MessageListQuery,
} from '../src/components/email-list-panel';

afterEach(cleanup);
beforeEach(() => {
  hook.mockReset();
  eventsHook.mockReset();
});

const base: Message = {
  id: 'm1',
  recipientEmail: 'r@example.invalid',
  recipientName: 'Rhea',
  subject: 'Quarterly',
  body: 'first',
  trackOpens: true,
  trackClicks: true,
  status: 'sent',
  createdAt: '2026-01-01T10:00:00.000Z',
  sentAt: '2026-01-01T10:00:00.000Z',
  opens: 2,
  clicks: 0,
  replies: 0,
  lastActivityAt: null,
};
const later: Message = {
  ...base,
  id: 'm2',
  body: '<img src=x onerror=alert(1)>',
  senderEmail: 'me@example.invalid',
  sentAt: '2026-01-03T10:00:00.000Z',
  opens: 0,
};

function page(
  items: Message[],
  total = items.length,
  hasMore = false,
  offset = 0,
) {
  return {
    isLoading: false,
    isError: false,
    data: { items, pagination: { limit: 50, offset, total, hasMore } },
    refetch: vi.fn(),
  };
}

describe('Conversation-first page layout', () => {
  it('keeps correspondence above selected-message details in the page layout', () => {
    const source = emailsSource;
    const conversation = source.indexOf('<ConversationTrail key={id}');
    const details = source.indexOf('Selected message details and tracking');
    const summary = source.indexOf('<MessageSummary m={m}');
    const signals = source.indexOf('<SignalHistory id={id}');
    expect(conversation).toBeGreaterThan(-1);
    expect(details).toBeGreaterThan(conversation);
    expect(summary).toBeGreaterThan(details);
    expect(signals).toBeGreaterThan(summary);
    expect(source.match(/<ConversationTrail key=/g)).toHaveLength(1);
  });
});

it('keeps typed reply edits when actual conversation polling replaces entries or errors', () => {
  hook.mockReturnValue(page([base]));
  const view = render(<ConversationTrail id="m1" />);
  fireEvent.click(screen.getByText('Reply fixture m1'));
  fireEvent.change(screen.getByLabelText('Reply fixture editor'), {
    target: { value: 'Keep my unsaved reply' },
  });
  for (const refreshed of [
    page([later]),
    { ...page([]), isLoading: true },
    { ...page([]), isError: true, error: new Error('Offline') },
    page([base, later]),
  ]) {
    hook.mockReturnValue(refreshed);
    view.rerender(<ConversationTrail id="m1" />);
    expect(
      (screen.getByLabelText('Reply fixture editor') as HTMLInputElement).value,
    ).toBe('Keep my unsaved reply');
  }
});

it('resets a reply session on the page’s keyed identity change and round trip', () => {
  hook.mockReturnValue(page([base, later]));
  const view = render(<ConversationTrail key="m1" id="m1" />);
  fireEvent.click(screen.getByText('Reply fixture m1'));
  expect(screen.getByLabelText('Reply fixture editor')).toBeTruthy();
  view.rerender(<ConversationTrail key="m2" id="m2" />);
  expect(screen.queryByLabelText('Reply fixture editor')).toBeNull();
  view.rerender(<ConversationTrail key="m1" id="m1" />);
  expect(screen.queryByLabelText('Reply fixture editor')).toBeNull();
});

describe('ConversationTrail', () => {
  it('renders chronologically with original-message links and safe bodies', () => {
    hook.mockReturnValue(page([later, base]));
    render(<ConversationTrail id="m1" />);
    const items = screen.getAllByTestId(/^conversation-item-/);
    expect(items.map((i) => i.dataset.testid)).toEqual([
      'conversation-item-m1',
      'conversation-item-m2',
    ]);
    expect(
      screen.getByTestId('link-conversation-message-m2').getAttribute('href'),
    ).toBe('/emails/m2');
    expect(screen.queryByTestId('link-conversation-message-m1')).toBeNull();
    expect(screen.getByTestId('text-conversation-sender-m2').textContent).toBe(
      'me@example.invalid',
    );
    expect(screen.getByTestId('text-conversation-total').textContent).toBe(
      '2 messages',
    );
    expect(document.querySelector('img')).toBeNull();
    expect(hook).toHaveBeenCalledWith('m1', 0, expect.anything());
  });

  it('shows error with retry and empty state', () => {
    const q = {
      isLoading: false,
      isError: true,
      error: new Error('boom'),
      refetch: vi.fn(),
    };
    hook.mockReturnValue(q);
    render(<ConversationTrail id="m1" />);
    expect(screen.getByText(/boom/)).toBeTruthy();
    cleanup();
    hook.mockReturnValue(page([]));
    render(<ConversationTrail id="m1" />);
    expect(screen.getByText('No linked correspondence')).toBeTruthy();
  });

  it('paginates by offset', () => {
    hook.mockReturnValue(page([base], 120, true));
    render(<ConversationTrail id="m1" />);
    fireEvent.click(screen.getByTestId('button-next-messages'));
    expect(hook).toHaveBeenLastCalledWith('m1', 50, expect.anything());
  });
});

function activityPage(id: string, offset: number) {
  return {
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    data: {
      items: [
        {
          id: `${id}-${offset}`,
          type: 'click',
          occurredAt: '2026-01-04T10:00:00.000Z',
          source: 'Unverified client request',
          automated: false,
          url: `https://example.invalid/${id}/${offset}`,
        },
      ],
      pagination: { limit: 50, offset, total: 51, hasMore: offset === 0 },
    },
  };
}

describe('Per-message conversation activity', () => {
  it('loads original events on demand without showing the reply events', () => {
    hook.mockReturnValue(page([base, later]));
    eventsHook.mockImplementation(activityPage);
    render(<ConversationTrail id="m2" />);
    expect(eventsHook).not.toHaveBeenCalled();
    const toggle = screen.getByTestId('button-message-activity-m1');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const original = within(screen.getByTestId('conversation-activity-m1'));
    expect(original.getByTestId('event-m1-0')).toBeTruthy();
    expect(original.getByText('https://example.invalid/m1/0')).toBeTruthy();
    expect(screen.queryByTestId('conversation-activity-m2')).toBeNull();
    expect(eventsHook).toHaveBeenCalledWith('m1', 0, expect.anything());
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('conversation-activity-m1')).toBeNull();
  });

  it('paginates each message independently and keeps original event IDs', () => {
    hook.mockReturnValue(page([base, later]));
    eventsHook.mockImplementation(activityPage);
    render(<ConversationTrail id="m2" />);
    for (const id of ['m1', 'm2'])
      fireEvent.click(screen.getByTestId(`button-message-activity-${id}`));
    const original = within(screen.getByTestId('conversation-activity-m1'));
    fireEvent.click(original.getByTestId('button-next-signals'));
    expect(original.getByTestId('event-m1-50')).toBeTruthy();
    expect(original.queryByTestId('event-m1-0')).toBeNull();
    const reply = within(screen.getByTestId('conversation-activity-m2'));
    expect(reply.getByTestId('event-m2-0')).toBeTruthy();
    expect(reply.queryByTestId('event-m1-50')).toBeNull();
    expect(eventsHook).toHaveBeenCalledWith('m1', 50, expect.anything());
    expect(eventsHook).toHaveBeenCalledWith('m2', 0, expect.anything());
  });
});

describe('EmailListPanel conversations', () => {
  it('highlights representative for selected older member and shows count/latest', () => {
    const rep: Message = {
      ...later,
      conversationId: 'c1',
      conversationMessageCount: 3,
      lastCommunicationAt: '2026-01-05T08:00:00.000Z',
    };
    const other: Message = { ...base, id: 'm9', conversationId: 'c2' };
    render(
      <EmailListPanel
        list={page([rep, other]) as unknown as MessageListQuery}
        search=""
        onSearchChange={vi.fn()}
        status="all"
        onStatusChange={vi.fn()}
        selected="m1"
        selectedConversationId="c1"
        isSignedIn
        offset={0}
        onOffsetChange={vi.fn()}
        hasActiveFilters={false}
        onCompose={vi.fn()}
      />,
    );
    expect(
      screen.getByTestId('row-email-m2').getAttribute('aria-current'),
    ).toBe('page');
    expect(
      screen.getByTestId('row-email-m9').getAttribute('aria-current'),
    ).toBeNull();
    expect(screen.getByTestId('text-conversation-count-m2').textContent).toBe(
      '3',
    );
    expect(screen.queryByTestId('text-conversation-count-m9')).toBeNull();
    expect(screen.getByTestId('text-latest-m2').getAttribute('dateTime')).toBe(
      '2026-01-05T08:00:00.000Z',
    );
  });
});
