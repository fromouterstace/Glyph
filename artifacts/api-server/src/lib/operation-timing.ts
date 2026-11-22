import { performance } from 'node:perf_hooks';
import { logger } from './logger';

type Stage =
  'mailbox' | 'provider' | 'storage' | 'conversation' | 'native' | 'reply';
type Operation =
  | 'label_import'
  | 'native_sync'
  | 'reply_sync'
  | 'native_sync_request'
  | 'native_sync_ownership';

/** Fixed field names only: never record owners, URLs, bodies, errors or tokens. */
export function operationTiming(
  operation: Operation,
  emit = (fields: object) => logger.info(fields, 'Mailbox operation timing'),
  now = () => performance.now(),
) {
  const started = now();
  const stages = {
    mailbox: 0,
    provider: 0,
    storage: 0,
    conversation: 0,
    native: 0,
    reply: 0,
  };
  return {
    async measure<T>(stage: Stage, work: () => Promise<T>): Promise<T> {
      const before = now();
      try {
        return await work();
      } finally {
        stages[stage] += now() - before;
      }
    },
    finish(ok: boolean) {
      const durationMs = Math.round(now() - started);
      if (ok && durationMs < 1_000) return;
      emit({
        operation,
        outcome: ok ? 'completed' : 'failed',
        durationMs,
        mailboxMs: Math.round(stages.mailbox),
        providerMs: Math.round(stages.provider),
        storageMs: Math.round(stages.storage),
        conversationMs: Math.round(stages.conversation),
        ...(operation === 'native_sync_request'
          ? {
              nativeMs: Math.round(stages.native),
              replyMs: Math.round(stages.reply),
            }
          : {}),
      });
    },
  };
}
