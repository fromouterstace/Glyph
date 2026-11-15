import { SignIn, SignUp } from '@clerk/react';
import { isEmbeddedAuthWindow } from '@/lib/auth-frame';

/** Managed Clerk uses the app proxy, not hosted accounts-domain popups. */
export function AuthForm({
  mode,
  basePath,
}: {
  mode: 'sign-in' | 'sign-up';
  basePath: string;
}) {
  if (isEmbeddedAuthWindow()) {
    const action = mode === 'sign-in' ? 'sign in' : 'sign up';
    return (
      <section
        className="w-full max-w-md rounded-sm border border-border bg-card p-6"
        aria-labelledby="auth-tab-title"
      >
        <h1 id="auth-tab-title" className="font-display text-xl font-bold">
          {mode === 'sign-in'
            ? 'Sign in outside Preview'
            : 'Create your account outside Preview'}
        </h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Google sign-in can be blocked inside embedded previews. Open this same
          app in a browser tab to continue securely.
        </p>
        <a
          href={`${basePath}/${mode}`}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-5 inline-flex rounded-sm bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          data-testid="link-auth-new-tab"
        >
          Open {action} in new tab
        </a>
        <p className="mt-3 text-xs text-muted-foreground">
          This Preview stays open. Your existing account and saved data are
          unchanged.
        </p>
      </section>
    );
  }
  const common = {
    routing: 'path' as const,
    oauthFlow: 'redirect' as const,
    forceRedirectUrl: `${basePath}/gmail`,
  };
  return mode === 'sign-in' ? (
    <SignIn
      {...common}
      path={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
    />
  ) : (
    <SignUp
      {...common}
      path={`${basePath}/sign-up`}
      signInUrl={`${basePath}/sign-in`}
    />
  );
}
