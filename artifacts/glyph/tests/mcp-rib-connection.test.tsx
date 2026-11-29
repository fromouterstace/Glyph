import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { McpRibConnection } from '@/components/mcp-rib-connection';

const h = vi.hoisted(() => ({
  result: undefined as unknown,
  pending: false,
  isError: false,
  error: undefined as unknown,
  mutate: vi.fn(),
}));

vi.mock('@workspace/api-client-react', () => ({
  useCheckMcpRibConnection: () => ({
    data: h.result,
    isPending: h.pending,
    isError: h.isError,
    error: h.error,
    mutate: h.mutate,
  }),
}));

vi.mock('@/lib/glyph', () => ({
  errorText: () => 'Request failed.',
}));

afterEach(() => {
  cleanup();
  h.result = undefined;
  h.pending = false;
  h.isError = false;
  h.error = undefined;
  vi.clearAllMocks();
});

it('starts unchecked and lets the administrator request a health check', () => {
  render(<McpRibConnection />);
  expect(screen.getByTestId('mcp-rib-state').textContent).toBe('Not checked');
  fireEvent.click(screen.getByTestId('button-check-mcp-rib'));
  expect(h.mutate).toHaveBeenCalledOnce();
});

it('shows connected status and escaped tool metadata', () => {
  h.result = {
    status: 'connected',
    checkedAt: '2026-11-29T00:00:00.000Z',
    bridgeStatus: 'MCP-Rib connection and bridge_status check succeeded.',
    tools: [
      {
        name: 'bridge_status',
        description: 'Reports bridge health.',
      },
      { name: 'glyph_request', description: 'Routes an authorized request.' },
    ],
  };
  render(<McpRibConnection />);
  expect(screen.getByTestId('mcp-rib-state').textContent).toBe('Connected');
  expect(screen.getAllByTestId('mcp-rib-tool')).toHaveLength(2);
  expect(screen.getByText('bridge_status')).toBeTruthy();
  expect(screen.getByTestId('mcp-rib-bridge-status').textContent).toContain(
    'succeeded',
  );
  expect(screen.getByTestId('button-check-mcp-rib').textContent).toBe(
    'Check again',
  );
});

it('shows the actionable authentication message without revealing the secret', () => {
  h.result = {
    status: 'unauthorized',
    checkedAt: '2026-11-29T00:00:00.000Z',
    bridgeStatus: 'MCP-Rib rejected the server credential.',
    tools: [],
  };
  render(<McpRibConnection />);
  expect(screen.getByTestId('mcp-rib-state').textContent).toBe(
    'Authentication rejected',
  );
  expect(screen.getByTestId('mcp-rib-message').textContent).toContain(
    'Update the Replit secret',
  );
});

it('shows request errors and disables the button while checking', () => {
  h.isError = true;
  h.pending = true;
  h.error = new Error('private backend detail');
  render(<McpRibConnection />);
  expect(screen.getByTestId('mcp-rib-state').textContent).toBe('Checking');
  expect(
    (screen.getByTestId('button-check-mcp-rib') as HTMLButtonElement).disabled,
  ).toBe(true);
  expect(screen.getByTestId('mcp-rib-request-error').textContent).toBe(
    'Request failed.',
  );
  expect(screen.queryByText('private backend detail')).toBeNull();
});
