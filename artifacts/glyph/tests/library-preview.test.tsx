import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { LibraryDocument } from '@workspace/api-client-react';
import { LibraryFilePreview } from '@/components/library-file-preview';
import { libraryPreviewKind } from '@/lib/library-preview';

const { download } = vi.hoisted(() => ({ download: vi.fn() }));
vi.mock('@workspace/api-client-react', () => ({
  downloadLibraryDocument: (...args: unknown[]) => download(...args),
}));
vi.mock('@/components/library-pdf-preview', () => ({
  default: () => <div data-testid="local-pdf-renderer">PDF pages</div>,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  download.mockReset();
});

const doc = (contentType: string): LibraryDocument => ({
  id: 'doc-1',
  name: 'reference',
  size: 10,
  contentType,
  category: 'inbound_copy',
  createdAt: '2026-01-01T00:00:00.000Z',
});

it('classifies safe browser previews and excludes active SVG content', () => {
  expect(libraryPreviewKind('application/pdf')).toBe('pdf');
  expect(libraryPreviewKind('image/png')).toBe('image');
  expect(libraryPreviewKind('image/svg+xml')).toBe('unsupported');
  expect(libraryPreviewKind('text/html')).toBe('text');
  expect(libraryPreviewKind('application/json')).toBe('text');
  expect(
    libraryPreviewKind(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ),
  ).toBe('unsupported');
});

it('renders text as inert text rather than interpreting uploaded markup', async () => {
  download.mockResolvedValueOnce(
    new Blob(['<script>document.body.dataset.compromised="yes"</script>']),
  );
  render(
    <LibraryFilePreview
      document={doc('text/html')}
      open
      onOpenChange={() => {}}
      onDownload={() => {}}
    />,
  );
  const preview = await screen.findByTestId('text-library-preview');
  expect(preview.textContent).toContain('<script>');
  expect(preview.querySelector('script')).toBeNull();
  expect(download).toHaveBeenCalledWith('doc-1');
});

it('uses a local PDF renderer rather than a broken native iframe and retains image previews', async () => {
  vi.stubGlobal('URL', {
    createObjectURL: vi.fn(() => 'blob:https://glyph.example/preview'),
    revokeObjectURL: vi.fn(),
  });
  download.mockResolvedValueOnce(new Blob(['%PDF']));
  const { rerender } = render(
    <LibraryFilePreview
      document={doc('application/pdf')}
      open
      onOpenChange={() => {}}
      onDownload={() => {}}
    />,
  );
  expect(await screen.findByTestId('local-pdf-renderer')).toBeTruthy();
  expect(document.querySelector('iframe,object,embed')).toBeNull();
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  expect(screen.getByTestId('button-preview-download')).toBeTruthy();

  download.mockResolvedValueOnce(new Blob(['image']));
  rerender(
    <LibraryFilePreview
      document={doc('image/png')}
      open
      onOpenChange={() => {}}
      onDownload={() => {}}
    />,
  );
  await waitFor(() => expect(download).toHaveBeenCalledTimes(2));
  expect(await screen.findByTestId('image-library-preview')).toBeTruthy();
});

it('keeps unsupported formats in the private download flow', async () => {
  render(
    <LibraryFilePreview
      document={doc('application/zip')}
      open
      onOpenChange={() => {}}
      onDownload={() => {}}
    />,
  );
  expect(
    screen.getByText(/cannot be safely previewed in the browser/i),
  ).toBeTruthy();
  expect(download).not.toHaveBeenCalled();
});
