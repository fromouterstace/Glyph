import { lazy, type ComponentType, type ReactNode } from 'react';
import { Show } from '@clerk/react';
import { Switch, Route, Redirect, useLocation, Link } from 'wouter';
import { ErrorBoundary } from '@/components/error-boundary';
import { ProtectedPage } from '@/components/protected-page';
import { GlyphMark } from '@/components/bits';
import { AuthForm } from '@/components/auth-form';
import { basePath } from '@/lib/app-paths';
import NotFound from '@/pages/not-found';

const Dashboard = lazy(() => import('@/pages/dashboard'));
const Emails = lazy(() => import('@/pages/emails'));
const ActivityPage = lazy(() => import('@/pages/activity'));
const SettingsPage = lazy(() => import('@/pages/settings'));
const AvailabilityPage = lazy(() => import('@/pages/availability'));
const GmailPage = lazy(() => import('@/pages/gmail'));
const SystemPage = lazy(() => import('@/pages/system'));
const ContactsPage = lazy(() => import('@/pages/contacts'));
const ContactDetailPage = lazy(() => import('@/pages/contact-detail'));
const CompaniesPage = lazy(() => import('@/pages/companies'));
const CompanyDetailPage = lazy(() => import('@/pages/company-detail'));
const SequencesPage = lazy(() => import('@/pages/sequences'));
const IndividualSequencesPage = lazy(
  () => import('@/pages/sequences-individual'),
);
const SequenceGroupPage = lazy(() => import('@/pages/sequence-group-detail'));
const SequenceDetailPage = lazy(() => import('@/pages/sequence-detail'));
const LeadsPage = lazy(() => import('@/pages/leads'));
const OpportunitiesPage = lazy(() => import('@/pages/opportunities'));
const LibraryPage = lazy(() => import('@/pages/library'));
const PublicCalendarBookingPage = lazy(
  () => import('@/pages/public-calendar-booking'),
);

function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="grain grid min-h-[100dvh] bg-background lg:grid-cols-[1fr_1.1fr]">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-sidebar p-10 text-sidebar-foreground lg:flex">
        <Link
          href="/"
          className="flex items-center gap-2.5"
          data-testid="link-auth-home"
        >
          <GlyphMark live />{' '}
          <span className="font-display text-2xl font-extrabold text-sidebar-accent-foreground">
            glyph
          </span>
        </Link>
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-sidebar-primary">
            1 x 1 px
          </div>
          <h2 className="font-display mt-3 text-5xl font-extrabold leading-[0.95] text-sidebar-accent-foreground">
            The smallest thing
            <br />
            in your email
            <br />
            tells you the most.
          </h2>
          <p className="mt-5 max-w-sm text-sm text-sidebar-foreground/70">
            Sign in to Glyph with Google or your email address. Connecting Gmail
            or Calendar is a separate step after sign-in.
          </p>
        </div>
        <div className="grid grid-cols-12 gap-1.5 opacity-70" aria-hidden>
          {Array.from({ length: 48 }).map((_, i) => (
            <span
              key={i}
              className={`aspect-square rounded-[2px] ${[7, 19, 30, 41].includes(i) ? 'bg-sidebar-primary' : 'bg-sidebar-accent'}`}
            />
          ))}
        </div>
      </div>
      <div className="flex items-center justify-center px-4 py-10">
        {children}
      </div>
    </div>
  );
}

function SignInPage() {
  return (
    <AuthFrame>
      <AuthForm mode="sign-in" basePath={basePath} />
    </AuthFrame>
  );
}

function SignUpPage() {
  return (
    <AuthFrame>
      <AuthForm mode="sign-up" basePath={basePath} />
    </AuthFrame>
  );
}

function HomeRedirect() {
  return (
    <>
      <Show when="signed-in">
        <Redirect to="/gmail" />
      </Show>
      <Show when="signed-out">
        <PublicLanding />
      </Show>
    </>
  );
}

function PublicLanding() {
  return (
    <AuthFrame>
      <div className="max-w-md space-y-5">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-primary">
          Gmail engagement signals
        </p>
        <h1 className="font-display text-4xl font-extrabold leading-tight">
          Know what happens after you send.
        </h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Sign in to see your tracked messages and follow the instructions for
          connecting Glyph to Gmail.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link
            href="/sign-in"
            className="rounded-sm bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"
          >
            Sign in
          </Link>
          <Link
            href="/sign-up"
            className="rounded-sm border border-border px-4 py-2.5 text-sm font-semibold"
          >
            Create account
          </Link>
        </div>
      </div>
    </AuthFrame>
  );
}

const wrap = (Page: ComponentType) => () => (
  <ProtectedPage>
    <Page />
  </ProtectedPage>
);
const AppHome = wrap(Dashboard);
const EmailsRoute = wrap(Emails);
const EmailAliasRoute = () => <Redirect to="/emails" />;
const ActivityRoute = wrap(ActivityPage);
const SettingsRoute = wrap(SettingsPage);
const AvailabilityRoute = wrap(AvailabilityPage);
const GmailRoute = wrap(GmailPage);
const SystemRoute = wrap(SystemPage);
const ContactsRoute = wrap(ContactsPage);
const ContactDetailRoute = wrap(ContactDetailPage);
const CompaniesRoute = wrap(CompaniesPage);
const CompanyDetailRoute = wrap(CompanyDetailPage);
const LeadsRoute = wrap(LeadsPage);
const OpportunitiesRoute = wrap(OpportunitiesPage);
const LibraryRoute = wrap(LibraryPage);
const SequencesRoute = wrap(SequencesPage);
const SequenceDetailRoute = wrap(SequenceDetailPage);
const SequenceGroupRoute = wrap(SequenceGroupPage);
const IndividualSequencesRoute = wrap(IndividualSequencesPage);

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

export function AppRoutes() {
  return (
    <RoutedErrorBoundary>
      <Switch>
        <Route path="/book/:token" component={PublicCalendarBookingPage} />
        <Route path="/" component={HomeRedirect} />
        <Route path="/app" component={AppHome} />
        <Route path="/email" component={EmailAliasRoute} />
        <Route path="/emails" component={EmailsRoute} />
        <Route path="/emails/:id" component={EmailsRoute} />
        <Route path="/contacts" component={ContactsRoute} />
        <Route path="/contacts/:id" component={ContactDetailRoute} />
        <Route path="/companies" component={CompaniesRoute} />
        <Route path="/companies/:companyId" component={CompanyDetailRoute} />
        <Route path="/leads" component={LeadsRoute} />
        <Route path="/opportunities" component={OpportunitiesRoute} />
        <Route path="/sequences" component={SequencesRoute} />
        <Route
          path="/sequences/individual"
          component={IndividualSequencesRoute}
        />
        <Route path="/sequences/groups/:id" component={SequenceGroupRoute} />
        <Route path="/sequences/:id" component={SequenceDetailRoute} />
        <Route path="/library" component={LibraryRoute} />
        <Route path="/activity" component={ActivityRoute} />
        <Route path="/settings/admin" component={SystemRoute} />
        <Route path="/settings" component={SettingsRoute} />
        <Route path="/availability" component={AvailabilityRoute} />
        <Route path="/gmail" component={GmailRoute} />
        <Route path="/system">
          <Redirect to="/settings/admin" replace />
        </Route>
        <Route path="/sign-in/*?" component={SignInPage} />
        <Route path="/sign-up/*?" component={SignUpPage} />
        <Route component={NotFound} />
      </Switch>
    </RoutedErrorBoundary>
  );
}
