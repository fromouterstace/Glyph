import { lazy, Suspense, useEffect, useState } from 'react';
import {
  downloadLibraryDocument,
  type LibraryDocument,
} from '@workspace/api-client-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { errorText } from '@/lib/glyph';
import { libraryPreviewKind } from '@/lib/library-preview';

const LibraryPdfPreview = lazy(() => import('./library-pdf-preview'));

type PreviewResult =
  | { documentId: string; status: 'error'; error: string }
  | { documentId: string; status: 'text'; text: string }
  | { documentId: string; status: 'pdf'; content: Blob }
  | { documentId: string; status: 'binary'; objectUrl: string };

export function LibraryFilePreview({
  document,
  open,
  onOpenChange,
  onDownload,
}: {
  document: LibraryDocument;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDownload: () => void;
}) {
  const kind = libraryPreviewKind(document.contentType);
  const [result, setResult] = useState<PreviewResult | null>(null);
  const preview = result?.documentId === document.id ? result : null;

  useEffect(() => {
    if (!open || kind === 'unsupported') return;
    let cancelled = false;
    let createdUrl: string | null = null;

    void downloadLibraryDocument(document.id)
      .then(async (content) => {
        if (kind === 'pdf') {
          if (!cancelled)
            setResult({ documentId: document.id, status: 'pdf', content });
          return;
        }
        if (kind === 'text') {
          const value = await content.text();
          if (!cancelled)
            setResult({
              documentId: document.id,
              status: 'text',
              text: value,
            });
          return;
        }
        createdUrl = URL.createObjectURL(
          new Blob([content], { type: document.contentType }),
        );
        if (cancelled) {
          URL.revokeObjectURL(createdUrl);
          return;
        }
        setResult({
          documentId: document.id,
          status: 'binary',
          objectUrl: createdUrl,
        });
      })
      .catch((cause: unknown) => {
        if (!cancelled)
          setResult({
            documentId: document.id,
            status: 'error',
            error: errorText(cause),
          });
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [document.contentType, document.id, kind, open]);

  function changeOpen(nextOpen: boolean) {
    if (!nextOpen) setResult(null);
    onOpenChange(nextOpen);
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="max-h-[92dvh] max-w-5xl gap-3 overflow-hidden rounded-md border-border bg-card p-4 sm:p-6">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle className="truncate font-display text-lg">
            {document.name}
          </DialogTitle>
          <DialogDescription>
            Signed-in preview · {document.contentType}
          </DialogDescription>
          <button
            type="button"
            onClick={onDownload}
            data-testid="button-preview-download"
            className="w-fit rounded-sm border border-border px-3 py-1.5 text-xs font-medium"
          >
            Download original
          </button>
        </DialogHeader>

        {kind === 'unsupported' ? (
          <div className="grid min-h-56 place-items-center rounded-sm border border-border bg-background p-6 text-center">
            <div className="max-w-md space-y-3">
              <p className="text-sm font-medium">
                This file format cannot be safely previewed in the browser.
              </p>
              <p className="text-sm text-muted-foreground">
                Download it to open it with a trusted application. The file is
                shared with signed-in Glyph users.
              </p>
              <button
                type="button"
                onClick={onDownload}
                data-testid="button-unsupported-download"
                className="rounded-sm bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Download file
              </button>
            </div>
          </div>
        ) : !preview ? (
          <div
            role="status"
            className="grid min-h-56 place-items-center rounded-sm border border-border bg-background text-sm text-muted-foreground"
          >
            Loading file preview…
          </div>
        ) : preview.status === 'error' ? (
          <div
            role="alert"
            className="grid min-h-56 place-items-center rounded-sm border border-border bg-background p-6 text-center text-sm text-destructive"
          >
            {preview.error}
          </div>
        ) : kind === 'image' && preview.status === 'binary' ? (
          <div className="grid min-h-56 max-h-[70dvh] place-items-center overflow-auto rounded-sm border border-border bg-background p-3">
            <img
              src={preview.objectUrl}
              alt={document.name}
              className="max-h-[66dvh] max-w-full object-contain"
              data-testid="image-library-preview"
            />
          </div>
        ) : kind === 'pdf' && preview.status === 'pdf' ? (
          <Suspense fallback={<p role="status">Loading PDF viewer…</p>}>
            <LibraryPdfPreview
              key={document.id}
              content={preview.content}
              name={document.name}
            />
          </Suspense>
        ) : kind === 'text' && preview.status === 'text' ? (
          <pre
            className="max-h-[70dvh] min-h-56 overflow-auto whitespace-pre-wrap break-words rounded-sm border border-border bg-background p-4 font-mono text-xs leading-relaxed"
            data-testid="text-library-preview"
          >
            {preview.text}
          </pre>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
