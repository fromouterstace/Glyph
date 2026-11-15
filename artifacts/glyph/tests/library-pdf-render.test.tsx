// @vitest-environment node
import { expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

it('parses a real PDF and paints its page instead of accepting an empty frame', async () => {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R /Resources << >> >>',
    '<< /Length 27 >>\nstream\n1 0 0 rg 10 10 50 50 re f\nendstream',
  ];
  let source = '%PDF-1.4\n';
  const offsets = objects.map((value, index) => {
    const offset = source.length;
    source += `${index + 1} 0 obj\n${value}\nendobj\n`;
    return offset;
  });
  const xref = source.length;
  source += 'xref\n0 5\n0000000000 65535 f \n';
  source += offsets
    .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
    .join('');
  source += `trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const task = getDocument({
    data: new TextEncoder().encode(source),
    useWasm: false,
  });
  try {
    const pdf = await task.promise;
    expect(pdf.numPages).toBe(1);
    const page = await pdf.getPage(1);
    // PDF.js exposes this factory as `object`; its Node surface implements the
    // same 2D canvas interface used by the browser renderer.
    type Surface = {
      canvas: HTMLCanvasElement;
      context: CanvasRenderingContext2D;
    };
    const factory = pdf.canvasFactory as {
      create(width: number, height: number): Surface;
      destroy(surface: Surface): void;
    };
    const surface = factory.create(100, 100);
    await page.render({
      canvas: surface.canvas,
      canvasContext: surface.context,
      viewport: page.getViewport({ scale: 1 }),
    }).promise;
    expect(Array.from(surface.context.getImageData(25, 75, 1, 1).data)).toEqual(
      [255, 0, 0, 255],
    );
    factory.destroy(surface);
  } finally {
    await task.destroy();
  }
});
