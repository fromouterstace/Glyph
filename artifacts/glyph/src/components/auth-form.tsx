import { SignIn, SignUp } from '@clerk/react';
import { safeAuthReturnPath } from '../lib/auth-redirect';

/** Managed Clerk uses the app proxy, not hosted accounts-domain popups. */
export function AuthForm({
  mode,
  basePath,
}: {
  mode: 'sign-in' | 'sign-up';
  basePath: string;
}) {
  if (window.self !== window.top) {
    return (
      <section className="w-full max-w-[420px] rounded-md border bg-card p-6 shadow-sm">
        <h1 className="font-display text-2xl font-extrabold">
          {mode === 'sign-in'
            ? 'Sign in to Glyph'
            : 'Create your Glyph account'}
        </h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Open Glyph in a separate browser tab to sign in. This keeps Google
          authentication outside the embedded preview. Gmail and Calendar access
          are requested separately after sign-in.
        </p>
        <a
          href={`${window.location.origin}${basePath}/${mode}`}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-5 inline-flex rounded bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
        >
          {mode === 'sign-in'
            ? 'Open sign-in in a new tab'
            : 'Open sign-up in a new tab'}
        </a>
      </section>
    );
  }
  const authReturnPath = safeAuthReturnPath(
    window.location.search,
    window.location.origin,
  );
  const signInTarget = authReturnPath
    ? `${window.location.origin}${authReturnPath}`
    : `${basePath}/gmail`;
  const alternateAuthUrl = authReturnPath
    ? `${basePath}/${mode === 'sign-in' ? 'sign-up' : 'sign-in'}?redirect_url=${encodeURIComponent(authReturnPath)}`
    : `${basePath}/${mode === 'sign-in' ? 'sign-up' : 'sign-in'}`;
  const common = {
    routing: 'path' as const,
    oauthFlow: 'redirect' as const,
    forceRedirectUrl: signInTarget,
  };
  return mode === 'sign-in' ? (
    <SignIn
      {...common}
      path={`${basePath}/sign-in`}
      signUpUrl={alternateAuthUrl}
    />
  ) : (
    <SignUp
      {...common}
      path={`${basePath}/sign-up`}
      signInUrl={alternateAuthUrl}
    />
  );
}
