import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { AuthForm } from '../src/components/auth-form';
import { mcpAuthorizationUrl } from '../src/lib/auth-redirect';

const forms = vi.hoisted(() => ({
  signIn: vi.fn(),
  signUp: vi.fn(),
  visit: vi.fn(),
  isSignedIn: false,
}));
vi.mock('../src/lib/auth-redirect', async (original) => ({
  ...(await original<typeof import('../src/lib/auth-redirect')>()),
  visitMcpAuthorization: forms.visit,
}));
vi.mock('@clerk/react', () => ({
  useAuth: () => ({ isSignedIn: forms.isSignedIn }),
  SignIn: (props: unknown) => {
    forms.signIn(props);
    return <div>Sign in</div>;
  },
  SignUp: (props: unknown) => {
    forms.signUp(props);
    return <div>Sign up</div>;
  },
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  forms.isSignedIn = false;
  window.history.replaceState({}, '', '/');
});

it.each(['', '/glyph'])(
  'both auth forms avoid hosted popup callbacks and retain base-aware routes at %s',
  (basePath) => {
    render(<AuthForm mode="sign-in" basePath={basePath} />);
    expect(forms.signIn).toHaveBeenCalledWith(
      expect.objectContaining({
        oauthFlow: 'redirect',
        routing: 'path',
        path: `${basePath}/sign-in`,
        signUpUrl: `${basePath}/sign-up`,
        forceRedirectUrl: `${basePath}/gmail`,
      }),
    );
    render(<AuthForm mode="sign-up" basePath={basePath} />);
    expect(forms.signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        oauthFlow: 'redirect',
        routing: 'path',
        path: `${basePath}/sign-up`,
        signInUrl: `${basePath}/sign-in`,
        forceRedirectUrl: `${basePath}/gmail`,
      }),
    );
  },
);

it('preserves only a same-origin MCP OAuth authorization return after sign-in', () => {
  const oauthPath = '/authorize?client_id=public-client&state=csrf-value';
  window.history.replaceState(
    {},
    '',
    `/sign-in?redirect_url=${encodeURIComponent(oauthPath)}`,
  );
  render(<AuthForm mode="sign-in" basePath="" />);
  expect(forms.signIn).toHaveBeenCalledWith(
    expect.objectContaining({
      forceRedirectUrl: `https://glyph.example${oauthPath}`,
      signUpUrl: `/sign-up?redirect_url=${encodeURIComponent(oauthPath)}`,
    }),
  );
});

it('does not accept external or non-authorization auth return paths', () => {
  for (const target of [
    'https://evil.example/authorize',
    '//evil.example/authorize',
    '/gmail',
    '/authorize/other',
  ]) {
    window.history.replaceState(
      {},
      '',
      `/sign-in?redirect_url=${encodeURIComponent(target)}`,
    );
    render(<AuthForm mode="sign-in" basePath="" />);
    expect(forms.signIn).toHaveBeenLastCalledWith(
      expect.objectContaining({
        forceRedirectUrl: '/gmail',
        signUpUrl: '/sign-up',
      }),
    );
    cleanup();
    vi.clearAllMocks();
  }
});

it('returns existing signed-in users to server authorization instead of Gmail', () => {
  forms.isSignedIn = true;
  const target = '/authorize?client_id=client&state=state';
  window.history.replaceState(
    {},
    '',
    `/sign-in?redirect_url=${encodeURIComponent(target)}`,
  );
  render(<AuthForm mode="sign-in" basePath="" />);
  expect(screen.getByRole('status').textContent).toContain(
    'Returning to Claude',
  );
  expect(forms.visit).toHaveBeenCalledWith(target);
  expect(forms.signIn).not.toHaveBeenCalled();
});

it('recognizes only same-origin server authorization navigation', () => {
  const origin = 'https://glyph.example';
  expect(mcpAuthorizationUrl('/authorize?state=one', origin)).toBe(
    `${origin}/authorize?state=one`,
  );
  expect(mcpAuthorizationUrl(`${origin}/authorize?state=one`, origin)).toBe(
    `${origin}/authorize?state=one`,
  );
  expect(
    mcpAuthorizationUrl('https://evil.example/authorize', origin),
  ).toBeNull();
  expect(mcpAuthorizationUrl('/gmail', origin)).toBeNull();
});

it.each(['sign-in', 'sign-up'] as const)(
  'opens %s outside embedded previews without forwarding query credentials',
  (mode) => {
    vi.stubGlobal('self', {});
    window.history.replaceState(
      {},
      '',
      '/sign-in?state=do-not-forward#private',
    );
    render(<AuthForm mode={mode} basePath="/glyph" />);
    const link = screen.getByRole('link', { name: /Open sign-/ });
    expect(link.getAttribute('href')).toBe(
      `https://glyph.example/glyph/${mode}`,
    );
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByText(/Gmail and Calendar/)).toBeTruthy();
    expect(forms.signIn).not.toHaveBeenCalled();
    expect(forms.signUp).not.toHaveBeenCalled();
    window.history.replaceState({}, '', '/');
  },
);
