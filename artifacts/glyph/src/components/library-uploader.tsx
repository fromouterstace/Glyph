import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  CheckCircle2,
  CircleAlert,
  Loader2,
  RotateCw,
  Upload,
  X,
} from 'lucide-react';
import {
  useCompleteLibraryUpload,
  useRequestLibraryUpload,
  type LibraryDocumentCategory,
} from '@workspace/api-client-react';
import { cn } from '@/lib/utils';
import { errorText } from '@/lib/glyph';
import {
  formatBytes,
  putToStorage,
  runUpload,
  type QueueItem,
  type UploadDeps,
} from '@/lib/library-upload';

export const CATEGORY_LABEL: Record<LibraryDocumentCategory, string> = {
  foundational: 'Foundational documents',
  sales: 'Sales assets',
};

const STAGE_LABEL: Record<QueueItem['stage'], string> = {
  queued: 'Waiting',
  requesting: 'Reserving space',
  uploading: 'Uploading',
  finalizing: 'Scanning & sanitizing',
  done: 'Saved to Library',
  failed: 'Failed',
};

let seq = 0;

export function LibraryUploader({
  onUploaded,
  disabled,
}: {
  onUploaded: () => void;
  disabled?: boolean;
}) {
  const [category, setCategory] = useState<LibraryDocumentCategory | null>(
    null,
  );
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [running, setRunning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const request = useRequestLibraryUpload();
  const complete = useCompleteLibraryUpload();
  const deps: UploadDeps = {
    request: (data) => request.mutateAsync({ data }),
    complete: (id) => complete.mutateAsync({ id }),
    put: putToStorage,
  };
  const active = useRef(true);
  const processing = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  const update = (next: QueueItem) =>
    setQueue((q) => q.map((i) => (i.key === next.key ? next : i)));

  async function process(items: QueueItem[]) {
    if (processing.current) return;
    processing.current = true;
    setRunning(true);
    try {
      for (const item of items) {
        if (!active.current) break;
        const result = await runUpload(item, deps, errorText, (next) => {
          if (active.current) update(next);
        });
        if (active.current && result.stage === 'done') onUploaded();
      }
    } finally {
      processing.current = false;
      if (active.current) setRunning(false);
    }
  }

  function addFiles(list: FileList | null) {
    if (!list?.length || !category || processing.current || running || disabled)
      return;
    const items: QueueItem[] = Array.from(list).map((file) => ({
      key: `u${++seq}`,
      file,
      category, // captured at start
      stage: 'queued',
    }));
    setQueue((q) => [...items, ...q.filter((i) => i.stage !== 'done')]);
    void process(items);
  }

  const blocked = !category || running || !!disabled;

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    addFiles(e.dataTransfer.files);
  }

  return (
    <section
      aria-label="Upload to Library"
      className="border border-card-border bg-card"
    >
      <div className="grid gap-0 md:grid-cols-[minmax(0,240px)_1fr]">
        <fieldset
          className="border-b border-card-border p-5 md:border-b-0 md:border-r"
          disabled={running || disabled}
        >
          <legend className="sr-only">Category</legend>
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-primary">
            Step 1 · Category
          </div>
          <div className="mt-3 space-y-2" role="radiogroup">
            {(Object.keys(CATEGORY_LABEL) as LibraryDocumentCategory[]).map(
              (c) => (
                <label
                  key={c}
                  data-testid={`radio-category-${c}`}
                  className={cn(
                    'flex cursor-pointer items-center gap-2.5 rounded-sm border px-3 py-2.5 text-sm transition-colors focus-within:ring-2 focus-within:ring-ring',
                    category === c
                      ? 'border-foreground bg-secondary font-medium'
                      : 'border-border hover:border-foreground/40',
                    (running || disabled) && 'cursor-not-allowed opacity-60',
                  )}
                >
                  <input
                    type="radio"
                    name="library-category"
                    value={c}
                    checked={category === c}
                    onChange={() => setCategory(c)}
                    className="accent-[hsl(var(--primary))]"
                  />
                  {CATEGORY_LABEL[c]}
                </label>
              ),
            )}
          </div>
        </fieldset>
        <div className="p-5">
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-primary">
            Step 2 · Files
          </div>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!blocked) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn(
              'mt-3 flex flex-col items-center justify-center gap-3 rounded-sm border border-dashed px-4 py-8 text-center transition-colors',
              dragging ? 'border-primary bg-primary/5' : 'border-input dotgrid',
              blocked && 'opacity-70',
            )}
          >
            <Upload className="size-5 text-muted-foreground" aria-hidden />
            <p className="text-sm text-muted-foreground">
              {!category
                ? 'Choose a category first, then pick or drop files.'
                : running
                  ? 'Uploading. Category is locked until the queue finishes.'
                  : `Drop files here to add to ${CATEGORY_LABEL[category]}.`}
            </p>
            <button
              type="button"
              data-testid="button-choose-files"
              disabled={blocked}
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-sm bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {running ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Upload className="size-4" aria-hidden />
              )}
              Choose files
            </button>
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,.txt,.csv,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.pptx"
              multiple
              hidden
              data-testid="input-library-files"
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <p className="font-mono text-[10px] text-muted-foreground">
              Up to 10 MiB per file. Shared account limit: 100 files / 100 MiB,
              including email attachments.
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              Files must pass Cloudmersive scanning and reconstruction before
              release. Executables, macros, archives and unverified files are
              blocked. Original files stay private and unchanged; downloads use
              the processed version and may differ in size or formatting.
            </p>
          </div>
          {queue.length > 0 && (
            <ul
              className="mt-4 divide-y divide-border border border-border"
              aria-live="polite"
              data-testid="list-upload-queue"
            >
              {queue.map((item) => (
                <QueueRow
                  key={item.key}
                  item={item}
                  canRetry={!running && !disabled}
                  onRetry={() => void process([item])}
                  onDismiss={() =>
                    setQueue((q) => q.filter((i) => i.key !== item.key))
                  }
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

function QueueRow({
  item,
  canRetry,
  onRetry,
  onDismiss,
}: {
  item: QueueItem;
  canRetry: boolean;
  onRetry: () => void;
  onDismiss: () => void;
}) {
  const active = !['done', 'failed', 'queued'].includes(item.stage);
  const retryable = item.stage === 'failed' && item.failedAt !== 'invalid';
  return (
    <li
      className="flex items-start gap-3 px-3 py-2.5 text-sm"
      data-testid={`row-upload-${item.key}`}
    >
      <span className="mt-0.5 shrink-0">
        {item.stage === 'done' ? (
          <CheckCircle2 className="size-4 text-[hsl(var(--chart-2))]" />
        ) : item.stage === 'failed' ? (
          <CircleAlert className="size-4 text-destructive" />
        ) : active ? (
          <Loader2 className="size-4 animate-spin text-primary" />
        ) : (
          <span className="block size-4 rounded-full border border-border" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium" title={item.file.name}>
          {item.file.name}
        </div>
        <div className="font-mono text-[11px] text-muted-foreground">
          {formatBytes(item.file.size)} · {CATEGORY_LABEL[item.category]} ·{' '}
          <span
            data-testid={`status-upload-${item.key}`}
            className={cn(
              item.stage === 'failed' && 'text-destructive',
              item.stage === 'done' && 'text-[hsl(var(--chart-2))]',
            )}
          >
            {STAGE_LABEL[item.stage]}
          </span>
        </div>
        {item.error && (
          <p
            role="alert"
            className="mt-1 text-xs text-destructive"
            data-testid={`text-upload-error-${item.key}`}
          >
            {item.error}
          </p>
        )}
      </div>
      {retryable && (
        <button
          type="button"
          onClick={onRetry}
          disabled={!canRetry}
          data-testid={`button-retry-upload-${item.key}`}
          className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-border px-2 py-1 text-xs font-medium hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <RotateCw className="size-3" aria-hidden />
          {item.failedAt === 'complete' ? 'Retry finalize' : 'Retry'}
        </button>
      )}
      {(item.stage === 'done' || item.stage === 'failed') && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={`Dismiss ${item.file.name}`}
          data-testid={`button-dismiss-upload-${item.key}`}
          className="shrink-0 rounded-sm p-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3.5" />
        </button>
      )}
    </li>
  );
}
