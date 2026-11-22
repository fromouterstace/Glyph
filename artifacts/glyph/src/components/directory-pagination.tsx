import { ChevronLeft, ChevronRight } from 'lucide-react';

export function DirectoryPagination({
  scope,
  offset,
  limit,
  total,
  shown,
  busy,
  onOffset,
}: {
  scope: 'contacts' | 'companies' | 'leads' | 'opportunities';
  offset: number;
  limit: number;
  total: number;
  shown: number;
  busy: boolean;
  onOffset: (offset: number) => void;
}) {
  return (
    <div className="flex items-center justify-between border-t border-border px-4 py-2.5 font-mono text-[11px] text-muted-foreground">
      <span data-testid={`text-${scope}-range`}>
        {offset + 1}-{Math.min(offset + shown, total)} of {total}
      </span>
      <div className="flex gap-1">
        <button
          type="button"
          data-testid={`button-${scope}-prev`}
          disabled={offset === 0 || busy}
          onClick={() => onOffset(Math.max(0, offset - limit))}
          aria-label="Previous page"
          className="rounded-sm border border-border p-1.5 hover:border-foreground/40 disabled:opacity-40"
        >
          <ChevronLeft className="size-3.5" />
        </button>
        <button
          type="button"
          data-testid={`button-${scope}-next`}
          disabled={offset + limit >= total || busy}
          onClick={() => onOffset(offset + limit)}
          aria-label="Next page"
          className="rounded-sm border border-border p-1.5 hover:border-foreground/40 disabled:opacity-40"
        >
          <ChevronRight className="size-3.5" />
        </button>
      </div>
    </div>
  );
}
