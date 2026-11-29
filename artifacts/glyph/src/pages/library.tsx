import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useUser } from '@clerk/react';
import { Download, Eye, FileText, Loader2, Search } from 'lucide-react';
import {
  downloadLibraryDocument,
  getListLibraryDocumentsQueryKey,
  useListLibraryDocuments,
  type LibraryDocument,
  type LibraryDocumentCategory,
} from '@workspace/api-client-react';
import { EmptyState, ErrorState, SectionHead } from '@/components/bits';
import { CATEGORY_LABEL, LibraryUploader } from '@/components/library-uploader';
import { errorText, stamp, useSession } from '@/lib/glyph';
import { formatBytes } from '@/lib/library-upload';
import { cn } from '@/lib/utils';
import { LibraryFilePreview } from '@/components/library-file-preview';

type Filter = 'all' | LibraryDocumentCategory;

function useLibraryBrowser() {
  const { canRequest } = useSession();
  const { user } = useUser();
  const qc = useQueryClient();
  const q = useListLibraryDocuments({
    query: {
      enabled: canRequest,
      queryKey: [...getListLibraryDocumentsQueryKey(), user?.id ?? 'anon'],
      refetchOnMount: true,
      staleTime: 30_000,
    },
  });
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const docs = q.data;

  const counts = useMemo(() => {
    const c: Record<Filter, number> = {
      all: 0,
      foundational: 0,
      sales: 0,
      inbound_copy: 0,
      outbound_copy: 0,
      sequitor_copy: 0,
      other: 0,
    };
    for (const d of docs ?? []) {
      c.all++;
      c[d.category]++;
    }
    return c;
  }, [docs]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (docs ?? []).filter(
      (d) =>
        (filter === 'all' || d.category === filter) &&
        (!term || d.name.toLowerCase().includes(term)),
    );
  }, [docs, search, filter]);

  const refresh = () =>
    qc.invalidateQueries({ queryKey: getListLibraryDocumentsQueryKey() });
  const identityKey = user?.id ?? 'anon';
  const loading = q.isLoading || (!docs && canRequest && !q.isError);
  const totalLabel = docs
    ? `${counts.all} file${counts.all === 1 ? '' : 's'}`
    : '';
  return {
    canRequest,
    identityKey,
    q,
    search,
    setSearch,
    filter,
    setFilter,
    docs,
    counts,
    visible,
    refresh,
    loading,
    totalLabel,
  };
}

export default function LibraryPage() {
  const {
    canRequest,
    identityKey,
    q,
    search,
    setSearch,
    filter,
    setFilter,
    docs,
    counts,
    visible,
    refresh,
    loading,
    totalLabel,
  } = useLibraryBrowser();
  return (
    <div className="rise space-y-6">
      <SectionHead
        kicker="Shared with signed-in Glyph users"
        title="Library"
        right={
          <span
            className="font-mono text-xs text-muted-foreground"
            data-testid="text-library-total"
          >
            {totalLabel}
          </span>
        }
      />
      <p className="max-w-2xl text-sm text-muted-foreground">
        Keep the documents you lean on every deal: positioning, pricing,
        one-pagers, case studies. All signed-in Glyph users can view and
        download Library files.
      </p>

      <LibraryUploader
        key={identityKey}
        onUploaded={() => {
          void refresh();
        }}
        disabled={!canRequest}
      />

      <section className="space-y-3" aria-label="Library files">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div
            role="tablist"
            aria-label="Filter by category"
            className="flex flex-wrap gap-1"
          >
            {(
              [
                'all',
                'foundational',
                'sales',
                'inbound_copy',
                'outbound_copy',
                'sequitor_copy',
                'other',
              ] as Filter[]
            ).map((f) => (
              <button
                key={f}
                role="tab"
                aria-selected={filter === f}
                data-testid={`tab-filter-${f}`}
                onClick={() => setFilter(f)}
                className={cn(
                  'rounded-sm border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  filter === f
                    ? 'border-foreground bg-foreground text-background'
                    : 'border-border bg-card hover:border-foreground/40',
                )}
              >
                {f === 'all' ? 'All' : CATEGORY_LABEL[f]}
                <span className="ml-1.5 font-mono opacity-70">{counts[f]}</span>
              </button>
            ))}
          </div>
          <label className="relative block md:w-72">
            <span className="sr-only">Search files by name</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by file name"
              data-testid="input-library-search"
              className="w-full rounded-sm border border-input bg-card py-2 pl-9 pr-3 text-sm outline-none focus:border-foreground/50 focus:ring-2 focus:ring-ring/30"
            />
          </label>
        </div>

        {loading ? (
          <div className="space-y-px border border-card-border bg-card">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 px-4 py-3.5">
                <div className="size-8 animate-pulse rounded-sm bg-muted" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3 w-1/3 animate-pulse rounded-sm bg-muted" />
                  <div className="h-2.5 w-1/5 animate-pulse rounded-sm bg-muted" />
                </div>
              </div>
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState error={errorText(q.error)} onRetry={() => q.refetch()} />
        ) : !docs?.length ? (
          <div className="border border-card-border bg-card">
            <EmptyState
              title="Your Library is empty"
              body="Pick a category above and upload your first document. Finished uploads appear here, newest first."
            />
          </div>
        ) : !visible.length ? (
          <div className="border border-card-border bg-card px-6 py-10 text-center text-sm text-muted-foreground">
            No files match
            {search.trim() ? ' that search' : ''}
            {filter !== 'all' ? ` in ${CATEGORY_LABEL[filter]}` : ''}.{' '}
            <button
              className="font-semibold text-primary underline-offset-4 hover:underline"
              data-testid="button-clear-filters"
              onClick={() => {
                setSearch('');
                setFilter('all');
              }}
            >
              Clear filters
            </button>
          </div>
        ) : (
          <ul
            className="divide-y divide-border border border-card-border bg-card"
            data-testid="list-library"
          >
            {visible.map((d) => (
              <DocRow key={d.id} doc={d} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function DocRow({ doc }: { doc: LibraryDocument }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      const blob = await downloadLibraryDocument(doc.id);
      const url = URL.createObjectURL(blob);
      try {
        const a = document.createElement('a');
        a.href = url;
        a.download = doc.name;
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li
      className="group flex flex-wrap items-center gap-3 px-4 py-3 transition-colors hover:bg-secondary/50"
      data-testid={`row-library-${doc.id}`}
    >
      <span className="grid size-8 shrink-0 place-items-center rounded-sm bg-accent text-accent-foreground">
        <FileText className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium" title={doc.name}>
          {doc.name}
        </div>
        <div className="font-mono text-[11px] text-muted-foreground">
          {formatBytes(doc.size)} · {stamp(doc.createdAt)}
        </div>
        {error && (
          <p role="alert" className="mt-1 text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
      <span
        className={cn(
          'rounded-sm px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider',
          doc.category !== 'foundational'
            ? 'bg-primary/10 text-primary'
            : 'bg-accent text-accent-foreground',
        )}
      >
        {CATEGORY_LABEL[doc.category]}
      </span>
      <button
        type="button"
        onClick={() => setPreviewOpen(true)}
        aria-label={`View ${doc.name}`}
        data-testid={`button-view-${doc.id}`}
        className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-card px-3 py-1.5 text-xs font-medium transition-colors hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Eye className="size-3.5" aria-hidden />
        View
      </button>
      <button
        type="button"
        onClick={() => {
          void download();
        }}
        disabled={busy}
        aria-label={`Download ${doc.name}`}
        data-testid={`button-download-${doc.id}`}
        className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-card px-3 py-1.5 text-xs font-medium transition-colors hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
      >
        {busy ? (
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
        ) : (
          <Download className="size-3.5" aria-hidden />
        )}
        Download
      </button>
      <LibraryFilePreview
        document={doc}
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        onDownload={() => {
          void download();
        }}
      />
    </li>
  );
}
