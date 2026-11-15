import { expect, it, vi } from 'vitest';
import { useInvalidateAll } from '@/lib/glyph';

const h = vi.hoisted(() => ({
  invalidate: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: h.invalidate }),
}));

it('refreshes message lists and details once rather than cancelling and restarting them', () => {
  const refresh = useInvalidateAll();
  refresh();
  expect(h.invalidate).toHaveBeenCalledTimes(5);
  const options = h.invalidate.mock.calls[0][0] as {
    predicate: (query: { queryKey: unknown[] }) => boolean;
  };
  expect(options.predicate({ queryKey: ['/api/glyph/messages'] })).toBe(true);
  expect(
    options.predicate({ queryKey: ['/api/glyph/messages/id', { offset: 25 }] }),
  ).toBe(true);
  expect(options.predicate({ queryKey: ['/unrelated'] })).toBe(false);
});
