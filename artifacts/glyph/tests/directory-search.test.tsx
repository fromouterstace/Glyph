import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { useDirectorySearch } from '../src/hooks/use-directory-search';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test('search is debounced, normalized, bounded and resets the current page', () => {
  vi.useFakeTimers();
  const { result } = renderHook(() => useDirectorySearch());
  act(() => result.current.setOffset(100));
  act(() => result.current.onSearch(`  ${'x'.repeat(250)}  `));
  expect(result.current.input).toHaveLength(254);
  expect(result.current.search).toBe('');
  act(() => vi.advanceTimersByTime(299));
  expect(result.current.offset).toBe(100);
  act(() => vi.advanceTimersByTime(1));
  expect(result.current.search).toBe('x'.repeat(200));
  expect(result.current.offset).toBe(0);
});
test('new input cancels the pending search and clear is debounced too', () => {
  vi.useFakeTimers();
  const { result } = renderHook(() => useDirectorySearch());
  act(() => result.current.onSearch('old'));
  act(() => vi.advanceTimersByTime(200));
  act(() => result.current.onSearch(' new '));
  act(() => vi.advanceTimersByTime(100));
  expect(result.current.search).toBe('');
  act(() => vi.advanceTimersByTime(200));
  expect(result.current.search).toBe('new');
  act(() => result.current.onSearch(''));
  act(() => vi.advanceTimersByTime(300));
  expect(result.current.search).toBe('');
});
test('unmount cancels pending work instead of leaking a search timer', () => {
  vi.useFakeTimers();
  const { result, unmount } = renderHook(() => useDirectorySearch());
  act(() => result.current.onSearch('pending'));
  expect(vi.getTimerCount()).toBe(1);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
