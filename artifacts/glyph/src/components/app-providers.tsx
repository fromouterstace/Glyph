import type { ReactNode } from 'react';
import { ClerkProvider } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/toaster';
import { AppSessionBridge } from '@/components/app-session-bridge';
import { createAppQueryClient } from '@/lib/query-client';
import { mcpAuthorizationUrl } from '@/lib/auth-redirect';
import { basePath, stripBase } from '@/lib/app-paths';
import { useLocation } from 'wouter';

const queryClient = createAppQueryClient();
const clerkPublishableKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;

if (!clerkPublishableKey) {
  throw new Error('Missing VITE_CLERK_PUBLISHABLE_KEY in .env file');
}

const INK = 'hsl(203 32% 13%)';
const clerkAppearance = {
  cssLayerName: 'clerk',
  options: {
    logoPlacement: 'inside' as const,
    logoLinkUrl: basePath || '/',
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: 'hsl(9 76% 50%)',
    colorForeground: INK,
    colorMutedForeground: 'hsl(203 12% 38%)',
    colorDanger: 'hsl(350 70% 44%)',
    colorBackground: 'hsl(40 40% 98.5%)',
    colorInput: 'hsl(40 33% 96%)',
    colorInputForeground: INK,
    colorNeutral: INK,
    fontFamily:
      "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    borderRadius: '0.375rem',
  },
  elements: {
    rootBox: 'w-full flex justify-center',
    cardBox:
      'bg-[hsl(40_40%_98.5%)] rounded-md w-[420px] max-w-full overflow-hidden border border-[hsl(38_18%_84%)] shadow-[0_24px_60px_-30px_hsl(203_32%_13%/0.45)]',
    card: '!shadow-none !border-0 !bg-transparent !rounded-none',
    footer: '!shadow-none !border-0 !bg-transparent !rounded-none',
    headerTitle:
      "text-[hsl(203_32%_13%)] font-extrabold text-2xl [font-family:'Bricolage_Grotesque',sans-serif]",
    headerSubtitle: 'text-[hsl(203_12%_38%)]',
    socialButtonsBlockButtonText: 'text-[hsl(203_32%_13%)] font-medium',
    formFieldLabel: 'text-[hsl(203_32%_13%)] font-medium',
    footerActionLink: 'text-[hsl(9_76%_46%)] font-semibold',
    footerActionText: 'text-[hsl(203_12%_38%)]',
    dividerText: 'text-[hsl(203_12%_38%)]',
    identityPreviewEditButton: 'text-[hsl(9_76%_46%)]',
    formFieldSuccessText: 'text-[hsl(176_45%_28%)]',
    alertText: 'text-[hsl(203_32%_13%)]',
    logoBox: 'h-11 justify-start',
    logoImage: 'h-11 w-11',
    socialButtonsBlockButton:
      'border border-[hsl(38_18%_80%)] bg-[hsl(40_33%_96%)] hover:bg-[hsl(38_26%_90%)]',
    formButtonPrimary:
      'bg-[hsl(9_76%_50%)] text-[hsl(40_40%_98.5%)] font-semibold shadow-none',
    formFieldInput:
      'border border-[hsl(38_16%_80%)] bg-[hsl(40_33%_96%)] text-[hsl(203_32%_13%)]',
    footerAction: 'bg-transparent',
    dividerLine: 'bg-[hsl(38_18%_84%)]',
    alert: 'border border-[hsl(350_60%_84%)] bg-[hsl(350_70%_96%)]',
    otpCodeFieldInput:
      'border border-[hsl(38_16%_80%)] text-[hsl(203_32%_13%)]',
    formFieldRow: 'mb-1',
    main: 'gap-5',
  },
};

export function AppProviders({ children }: { children: ReactNode }) {
  const [, setLocation] = useLocation();
  const navigate = (target: string, replace = false) => {
    const authorization = mcpAuthorizationUrl(target, window.location.origin);
    if (authorization) {
      if (replace) window.location.replace(authorization);
      else window.location.assign(authorization);
      return;
    }
    setLocation(stripBase(target), { replace });
  };

  return (
    <ClerkProvider
      publishableKey={clerkPublishableKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signIn: {
          start: {
            title: 'Sign in to Glyph',
            subtitle: 'Access your account with Google or your email address',
          },
        },
        signUp: {
          start: {
            title: 'Create your Glyph account',
            subtitle: 'Connect Gmail or Calendar separately after sign-up',
          },
        },
      }}
      routerPush={(to) => navigate(to)}
      routerReplace={(to) => navigate(to, true)}
    >
      <QueryClientProvider client={queryClient}>
        <AppSessionBridge />
        <TooltipProvider>
          {children}
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}
