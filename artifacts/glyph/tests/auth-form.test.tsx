import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { AuthForm } from '../src/components/auth-form';

const forms = vi.hoisted(() => ({
  signIn: vi.fn(),
  signUp: vi.fn(),
  embedded: vi.fn(() => false),
}));
vi.mock('../src/lib/auth-frame', () => ({
  isEmbeddedAuthWindow: forms.embedded,
}));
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
  forms.embedded.mockReturnValue(false);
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

it.each([
  ['sign-in', 'sign in'],
  ['sign-up', 'sign up'],
] as const)(
  'framed %s uses a same-app new-tab handoff without mounting OAuth controls',
  (mode, action) => {
    forms.embedded.mockReturnValue(true);
    for (const basePath of ['', '/glyph']) {
      const view = render(<AuthForm mode={mode} basePath={basePath} />);
      const link = screen.getByRole('link', {
        name: `Open ${action} in new tab`,
      });
      expect(link.getAttribute('href')).toBe(`${basePath}/${mode}`);
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
      expect(forms.signIn).not.toHaveBeenCalled();
      expect(forms.signUp).not.toHaveBeenCalled();
      view.unmount();
    }
  },
);
