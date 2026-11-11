import { useState } from 'react';
import { Link } from 'wouter';
import {
  useGetMessageConversation,
  getGetMessageConversationQueryKey,
  type Message,
} from '@workspace/api-client-react';
import { EmptyState, ErrorState } from '@/components/bits';
import { EmailBody } from '@/components/email-body';
import { MessageEngagement } from '@/components/engagement';
import { HistoryPagination } from '@/components/history-pagination';
import { Skeleton } from '@/components/ui/skeleton';
import { SignalHistory } from '@/components/signal-history';
import {
  MessageReplyActions,
  ReplyDraftComposer,
} from '@/components/message-reply-actions';
import { errorText, stamp, usePoll } from '@/lib/glyph';
import { cn } from '@/lib/utils';

function when(m: Message) {
  return m.sentAt ?? m.createdAt;
}

/** Oldest first; ties fall back to id so ordering stays stable across polls. */
export function chronological(items: Message[]) {
  return [...items].sort((a, b) => {
    const d = Date.parse(when(a)) - Date.parse(when(b));
    return d !== 0 ? d : a.id.localeCompare(b.id);
  });
}

/**
 * Owner-scoped conversation built from verified references by the server.
 * Each entry keeps its own signals; nothing is merged into a person-level read.
 */
export function ConversationTrail({ id }: { id: string }) {
  const poll = usePoll();
  const [offset, setOffset] = useState(0);
  const [replyDraft, setReplyDraft] = useState<Message | null>(null);
  const q = useGetMessageConversation(id, offset, {
    query: {
      refetchInterval: poll,
      queryKey: getGetMessageConversationQueryKey(id, offset),
    },
  });
  const items = chronological(q.data?.items ?? []);
  const pagination = q.data?.pagination;

  return (
    <section
      className="border-t border-border"
      data-testid="section-conversation"
      aria-label="Conversation"
    >
      <div className="flex items-baseline justify-between gap-3 border-b border-border px-5 py-3 md:px-6">
        <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
          Conversation
        </div>
        {pagination && (
          <span
            className="font-mono text-[10px] tabular-nums text-muted-foreground"
            data-testid="text-conversation-total"
          >
            {pagination.total} {pagination.total === 1 ? 'message' : 'messages'}
          </span>
        )}
      </div>
      {q.isLoading ? (
        <div
          className="space-y-3 p-5 md:p-6"
          data-testid="conversation-loading"
        >
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-20" />
          <Skeleton className="h-5 w-1/3" />
        </div>
      ) : q.isError ? (
        <div className="p-5 md:p-6">
          <ErrorState error={errorText(q.error)} onRetry={() => q.refetch()} />
        </div>
      ) : !items.length ? (
        <EmptyState
          title="No linked correspondence"
          body="Only messages connected by verified Gmail references appear here. Matching subjects alone are never merged."
        />
      ) : (
        <ol className="relative">
          {items.map((m) => (
            <ConversationEntry
              key={m.id}
              m={m}
              current={m.id === id}
              onReply={setReplyDraft}
            />
          ))}
        </ol>
      )}
      {pagination && pagination.total > pagination.limit && (
        <HistoryPagination
          scope="messages"
          unit="messages"
          offset={offset}
          total={pagination.total}
          itemCount={items.length}
          hasMore={pagination.hasMore}
          onOffsetChange={setOffset}
          capMessage="Browsing stops at the offset limit; every message stays stored."
        />
      )}
      <ReplyDraftComposer draft={replyDraft} onDraftChange={setReplyDraft} />
    </section>
  );
}

function ConversationEntry({
  m,
  current,
  onReply,
}: {
  m: Message;
  current: boolean;
  onReply: (draft: Message) => void;
}) {
  return (
    <li
      data-testid={`conversation-item-${m.id}`}
      className={cn(
        'relative border-b border-border px-5 py-4 last:border-b-0 md:px-6',
        current && 'bg-muted/60 shadow-[inset_2px_0_0_hsl(var(--primary))]',
      )}
    >
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span
          className="text-sm font-medium"
          data-testid={`text-conversation-sender-${m.id}`}
        >
          {m.senderEmail || 'Sender not recorded'}
        </span>
        <span className="font-mono text-[10px] text-muted-foreground">
          to {m.toEmails?.length ? m.toEmails.join(', ') : m.recipientEmail}
        </span>
        <time
          dateTime={when(m)}
          className="ml-auto font-mono text-[10px] tabular-nums text-muted-foreground"
          data-testid={`text-conversation-time-${m.id}`}
        >
          {stamp(when(m))}
        </time>
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {current ? (
          <span className="font-mono text-[10px] uppercase tracking-wider text-primary">
            Viewing this message
          </span>
        ) : (
          <Link
            href={`/emails/${m.id}`}
            data-testid={`link-conversation-message-${m.id}`}
            className="font-mono text-[10px] uppercase tracking-wider text-primary underline-offset-2 hover:underline"
          >
            Open original message
          </Link>
        )}
        <MessageEngagement m={m} compact />
      </div>
      <div className="text-sm">
        <EmailBody message={m} />
      </div>
      <ConversationActivity message={m} />
      <MessageReplyActions message={m} onDraft={onReply} />
    </li>
  );
}

function ConversationActivity({ message }: { message: Message }) {
  const [expanded, setExpanded] = useState(false);
  const regionId = `conversation-activity-${message.id}`;
  return (
    <div className="mt-3">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={regionId}
        data-testid={`button-message-activity-${message.id}`}
        className="rounded-sm border border-border px-3 py-2 text-xs font-medium hover:bg-muted"
        onClick={() => setExpanded((value) => !value)}
      >
        {expanded ? 'Hide activity' : 'Show activity'}
      </button>
      {expanded && (
        <section
          id={regionId}
          aria-label={`Activity for ${message.subject}`}
          className="mt-3 border border-border"
          data-testid={regionId}
        >
          <SignalHistory id={message.id} message={message} />
        </section>
      )}
    </div>
  );
}
