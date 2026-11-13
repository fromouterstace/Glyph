import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { DirectoryPagination } from '../src/components/directory-pagination';

afterEach(cleanup);
for (const scope of ['contacts', 'companies'] as const) {
  test(`${scope} pagination preserves IDs, bounded ranges and offsets`, () => {
    const onOffset = vi.fn();
    render(
      <DirectoryPagination
        scope={scope}
        offset={50}
        limit={50}
        total={75}
        shown={50}
        busy={false}
        onOffset={onOffset}
      />,
    );
    expect(screen.getByTestId(`text-${scope}-range`).textContent).toBe(
      '51-75 of 75',
    );
    expect(
      screen.getByTestId(`button-${scope}-next`).hasAttribute('disabled'),
    ).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    expect(onOffset).toHaveBeenCalledWith(0);
  });
  test(`${scope} pagination blocks both controls while refreshing`, () => {
    const onOffset = vi.fn();
    const props = {
      scope,
      offset: 0,
      limit: 50,
      total: 100,
      shown: 50,
      onOffset,
    };
    const view = render(<DirectoryPagination {...props} busy />);
    const previous = screen.getByRole('button', { name: 'Previous page' });
    const next = screen.getByRole('button', { name: 'Next page' });
    fireEvent.click(next);
    expect(onOffset).not.toHaveBeenCalled();
    expect(previous.hasAttribute('disabled')).toBe(true);
    expect(next.hasAttribute('disabled')).toBe(true);
    view.rerender(<DirectoryPagination {...props} busy={false} />);
    expect(previous.hasAttribute('disabled')).toBe(true);
    fireEvent.click(next);
    expect(onOffset).toHaveBeenCalledWith(50);
  });
}
