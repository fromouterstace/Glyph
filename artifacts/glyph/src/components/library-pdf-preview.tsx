import { useEffect, useRef, useState } from 'react';
import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentProxy,
} from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?worker&url';

// Bundle the matching worker locally. Never send private documents to a CDN/viewer.
GlobalWorkerOptions.workerSrc = workerUrl;

export default function LibraryPdfPreview({
  content,
  name,
}: {
  content: Blob;
  name: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [rendered, setRendered] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let loading: ReturnType<typeof getDocument> | undefined;
    void content
      .arrayBuffer()
      .then(async (bytes) => {
        if (cancelled) return;
        loading = getDocument({
          data: new Uint8Array(bytes),
          useWasm: false,
          isOffscreenCanvasSupported: false,
        });
        const document = await loading.promise;
        if (!cancelled) setPdf(document);
      })
      .catch(() => {
        if (!cancelled)
          setError(
            'This PDF could not be opened. It may be damaged or password-protected. You can still download the original.',
          );
      });
    return () => {
      cancelled = true;
      void loading?.destroy();
    };
  }, [content]);

  useEffect(() => {
    if (!pdf) return;
    let cancelled = false;
    let task:
      | ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']>
      | undefined;
    void pdf
      .getPage(page)
      .then(async (documentPage) => {
        if (cancelled || !canvas.current) return;
        const viewport = documentPage.getViewport({ scale: 1 });
        // Bound bitmap memory even for PDFs declaring enormous page dimensions.
        const scale = Math.min(
          1.5,
          1800 / Math.max(viewport.width, viewport.height),
        );
        const sized = documentPage.getViewport({ scale });
        canvas.current.width = Math.ceil(sized.width);
        canvas.current.height = Math.ceil(sized.height);
        task = documentPage.render({ canvas: canvas.current, viewport: sized });
        await task.promise;
        if (!cancelled) setRendered(page);
      })
      .catch(() => {
        if (!cancelled)
          setError(
            'This PDF page could not be displayed. Download the original to open it in a trusted PDF reader.',
          );
      });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [pdf, page]);

  return (
    <div className="space-y-2" data-testid="library-pdf-viewer">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <button
          type="button"
          disabled={!pdf || page <= 1 || rendered !== page}
          onClick={() => setPage(page - 1)}
          className="rounded-sm border border-border px-3 py-2 disabled:opacity-40"
        >
          Previous page
        </button>
        <span aria-live="polite">
          {pdf ? `Page ${page} of ${pdf.numPages}` : 'Opening PDF…'}
        </span>
        <button
          type="button"
          disabled={!pdf || page >= pdf.numPages || rendered !== page}
          onClick={() => setPage(page + 1)}
          className="rounded-sm border border-border px-3 py-2 disabled:opacity-40"
        >
          Next page
        </button>
      </div>
      {error ? (
        <p role="alert" className="p-4 text-sm text-destructive">
          {error}
        </p>
      ) : (
        <div className="h-[65dvh] min-h-64 overflow-auto rounded-sm border border-border bg-muted p-2">
          {rendered !== page && (
            <p role="status" className="p-4 text-sm">
              Rendering PDF page…
            </p>
          )}
          <canvas
            ref={canvas}
            role="img"
            aria-label={`${name}, page ${page}`}
            className={`mx-auto max-w-full bg-white ${rendered !== page ? 'invisible' : ''}`}
            data-testid="canvas-library-pdf"
          />
        </div>
      )}
    </div>
  );
}
