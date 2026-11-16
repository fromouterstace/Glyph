import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  getDocument: vi.fn(),
  getPage: vi.fn(),
  render: vi.fn(),
  cancel: vi.fn(),
  destroy: vi.fn(),
}));
vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {},
  getDocument: h.getDocument,
}));
import LibraryPdfPreview from '@/components/library-pdf-preview';

const content = { arrayBuffer: async () => new ArrayBuffer(12) } as Blob;
beforeEach(() => {
  vi.clearAllMocks();
  h.render.mockReturnValue({ promise: Promise.resolve(), cancel: h.cancel });
  h.getPage.mockResolvedValue({
    getViewport: ({ scale }: { scale: number }) => ({
      width: 600 * scale,
      height: 800 * scale,
    }),
    render: h.render,
  });
  h.getDocument.mockReturnValue({
    promise: Promise.resolve({ numPages: 2, getPage: h.getPage }),
    destroy: h.destroy,
  });
});
afterEach(cleanup);

it('renders authenticated bytes locally, paginates, and releases PDF work on close', async () => {
  const view = render(
    <LibraryPdfPreview content={content} name="Private.pdf" />,
  );
  await waitFor(() => expect(h.render).toHaveBeenCalledOnce());
  expect(h.getDocument.mock.calls[0][0]).toMatchObject({
    data: expect.any(Uint8Array),
    useWasm: false,
  });
  expect(h.getDocument.mock.calls[0][0]).not.toHaveProperty('url');
  expect(screen.getByRole('img', { name: 'Private.pdf, page 1' })).toBeTruthy();
  expect(screen.getByText('Page 1 of 2')).toBeTruthy();
  const next = screen.getByRole('button', {
    name: 'Next page',
  }) as HTMLButtonElement;
  await waitFor(() => expect(next.disabled).toBe(false));
  fireEvent.click(next);
  await waitFor(() => expect(h.getPage).toHaveBeenLastCalledWith(2));
  await waitFor(() =>
    expect(
      (
        screen.getByRole('button', {
          name: 'Previous page',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  view.unmount();
  expect(h.destroy).toHaveBeenCalledOnce();
  expect(h.cancel).toHaveBeenCalled();
});

it('reports malformed or password-protected documents instead of a blank frame', async () => {
  h.getDocument.mockReturnValue({
    promise: Promise.reject(new Error('Invalid PDF')),
    destroy: h.destroy,
  });
  render(<LibraryPdfPreview content={content} name="Broken.pdf" />);
  expect((await screen.findByRole('alert')).textContent).toMatch(
    /damaged or password-protected/,
  );
});

it('shows an explicit error when a page cannot render', async () => {
  h.render.mockImplementation(() => ({
    promise: Promise.reject(new Error('Render failed')),
    cancel: h.cancel,
  }));
  render(<LibraryPdfPreview content={content} name="Broken page.pdf" />);
  expect((await screen.findByRole('alert')).textContent).toMatch(
    /page could not be displayed/,
  );
});

it('does not start PDF work when closed before file bytes arrive', async () => {
  let finish!: (buffer: ArrayBuffer) => void;
  const pending = {
    arrayBuffer: () =>
      new Promise<ArrayBuffer>((resolve) => {
        finish = resolve;
      }),
  } as Blob;
  const view = render(<LibraryPdfPreview content={pending} name="Late.pdf" />);
  view.unmount();
  await act(async () => finish(new ArrayBuffer(8)));
  expect(h.getDocument).not.toHaveBeenCalled();
});
