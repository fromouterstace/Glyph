import { useUser } from '@clerk/react';
import { Link } from 'wouter';
import { ShieldCheck } from 'lucide-react';
import {
  getGetSystemAccessQueryKey,
  useGetSystemAccess,
} from '@workspace/api-client-react';
import { useSession } from '@/lib/glyph';
import { McpRibConnection } from '@/components/mcp-rib-connection';

export function AdminSettings() {
  const { isSignedIn } = useSession();
  const { user } = useUser();
  const access = useGetSystemAccess({
    query: {
      enabled: isSignedIn,
      retry: false,
      staleTime: 60_000,
      queryKey: [...getGetSystemAccessQueryKey(), user?.id ?? 'signed-out'],
    },
  });
  if (!isSignedIn || !access.data?.isSystemAdmin) return null;
  return (
    <section
      className="space-y-3 border border-border bg-card p-5"
      data-testid="settings-administration"
    >
      <h2 className="flex items-center gap-2 font-display text-lg font-bold">
        <ShieldCheck className="size-4" />
        Administration
      </h2>
      <p className="text-sm text-muted-foreground">
        View aggregate system activity and health. Private account content
        remains owner-restricted.
      </p>
      <McpRibConnection />
      <Link
        href="/settings/admin"
        data-testid="link-settings-admin"
        className="inline-flex rounded-sm border border-border px-3 py-2 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Open admin dashboard
      </Link>
    </section>
  );
}
