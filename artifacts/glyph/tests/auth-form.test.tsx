import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { AuthForm } from '../src/components/auth-form';

const forms = vi.hoisted(() => ({ signIn: vi.fn(), signUp: vi.fn() }));
vi.mock('@clerk/react', () => ({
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
