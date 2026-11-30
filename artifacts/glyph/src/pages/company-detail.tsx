import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'wouter';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Pencil } from 'lucide-react';
import {
  getGetCompanyQueryKey,
  getGetSettingsQueryKey,
  useGetCompany,
  useGetSettings,
  useUpdateCompany,
  type CompanyProfileInput,
} from '@workspace/api-client-react';
import { Avatar, EmptyState, ErrorState, ReadOnlyTag } from '@/components/bits';
import { OffsetPager } from '@/components/contact-profile';
import {
  CompanyCaveat,
  CompanyEditor,
  CompanyLinks,
  companyToInput,
  isCompanyQueryKey,
  sinceLabel,
  toPayload,
} from '@/components/company-profile';
import { CompanyResearchPanel } from '@/components/company-research';
import { CompanySdrDrafts } from '@/components/company-sdr-drafts';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { errorText, stamp, usePoll, useSession } from '@/lib/glyph';

function companyAllowsEdits(
  data: { company: { canEdit?: boolean } } | undefined,
) {
  return data?.company.canEdit !== false;
}

export default function CompanyDetailPage() {
  const raw = useParams<{ domain: string }>().domain ?? '';
  let domain = raw;
  try {
    domain = decodeURIComponent(raw).toLowerCase();
  } catch {
    /* keep raw */
  }
  // Keyed by domain: edits and offsets reset when the company changes.
  return <CompanyLoader key={domain} domain={domain} />;
}

function useCompanyEditor(domain: string) {
  const { isSignedIn } = useSession();
  const poll = usePoll();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [offset, setOffset] = useState(0);
  const [edits, setEdits] = useState<CompanyProfileInput | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const settings = useGetSettings({
    query: { enabled: isSignedIn, queryKey: getGetSettingsQueryKey() },
  });
  const accountLocked = !isSignedIn || (settings.data?.readOnly ?? true);

  const params = { offset };
  const q = useGetCompany(domain, params, {
    query: {
      enabled: isSignedIn && !!domain,
      refetchInterval: poll,
      queryKey: getGetCompanyQueryKey(domain, params),
      placeholderData: keepPreviousData,
    },
  });

  const upd = useUpdateCompany({
    mutation: {
      onSuccess: () => {
        setEdits(null);
        setSaveError(null);
        toast({ title: 'Company saved' });
        // Refresh every list and detail variant (all searches, pages, offsets).
        void qc.invalidateQueries({
          predicate: (x) => isCompanyQueryKey(x.queryKey),
        });
      },
      onError: (err) => setSaveError(errorText(err)),
    },
  });
  const locked = accountLocked || !companyAllowsEdits(q.data);

  const status = (q.error as { status?: number } | null)?.status;
  const loading = q.isLoading || (!isSignedIn && !q.data);
  return {
    isSignedIn,
    setOffset,
    edits,
    setEdits,
    saveError,
    setSaveError,
    q,
    upd,
    locked,
    status,
    loading,
    accountLocked,
  };
}

export function CompanyLoader({ domain }: { domain: string }) {
  const {
    setOffset,
    edits,
    setEdits,
    saveError,
    setSaveError,
    q,
    upd,
    locked,
    status,
    loading,
    accountLocked,
  } = useCompanyEditor(domain);
  let body: ReactNode;
  if (loading)
    body = (
      <div className="space-y-4" data-testid="state-loading">
        <Skeleton className="h-14 w-72" />
        <Skeleton className="h-64" />
      </div>
    );
  else if (status === 404)
    body = (
      <EmptyState
        title="Company not found"
        body="No company record exists for this domain. Public mailbox providers are not grouped as companies."
      />
    );
  else if (q.isError || !q.data)
    body = (
      <ErrorState error={errorText(q.error)} onRetry={() => q.refetch()} />
    );
  else {
    const d = q.data;
    const c = d.company;
    body = (
      <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <div className="space-y-5">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-primary">
              {c.domain}
            </div>
            <div className="mt-1 flex items-start gap-3">
              <h1
                className="font-display text-3xl font-extrabold leading-tight md:text-4xl"
                data-testid="text-company-name"
              >
                {c.name}
              </h1>
              {!edits && (
                <button
                  disabled={locked}
                  onClick={() => {
                    setSaveError(null);
                    setEdits(companyToInput(c));
                  }}
                  data-testid="button-edit-company"
                  aria-label="Edit company"
                  title={locked ? 'Read-only' : 'Edit company'}
                  className="mt-2 rounded-sm border border-border p-1.5 text-muted-foreground hover:border-foreground/40 hover:text-foreground disabled:opacity-40"
                >
                  <Pencil className="size-3.5" />
                </button>
              )}
              {locked && <ReadOnlyTag className="mt-3" />}
            </div>
            <div
              className="mt-1 font-mono text-xs text-primary"
              data-testid="text-company-days"
            >
              {sinceLabel(c.daysSinceLastCommunication)}
              {c.lastCommunicationAt && (
                <span className="text-muted-foreground">
                  {' '}
                  · {stamp(c.lastCommunicationAt)}
                </span>
              )}
            </div>
            <div className="mt-2">
              <CompanyLinks company={c} />
            </div>
          </div>
          {edits && !locked && (
            <CompanyEditor
              company={c}
              value={edits}
              onChange={setEdits}
              saving={upd.isPending}
              error={saveError}
              onCancel={() => {
                setEdits(null);
                setSaveError(null);
              }}
              onSave={() =>
                upd.mutate({
                  domain: c.domain,
                  data: toPayload(edits),
                })
              }
            />
          )}
          <CompanyCaveat />
          <CompanyResearchPanel
            domain={c.domain}
            accountLocked={accountLocked}
          />
          <CompanySdrDrafts domain={c.domain} />
        </div>
        <section className="border border-border bg-card self-start">
          <h2 className="flex items-baseline justify-between border-b border-border px-4 py-2.5">
            <span className="font-display text-lg font-bold">
              Points of contact
            </span>
            <span
              className="font-mono text-[11px] text-muted-foreground"
              data-testid="text-company-contact-total"
            >
              {d.totalContacts} total
            </span>
          </h2>
          {d.contacts.length ? (
            <ul className="divide-y divide-border">
              {d.contacts.map((p) => {
                const name = `${p.firstName} ${p.lastName}`.trim();
                return (
                  <li key={p.id}>
                    <Link
                      href={`/contacts/${p.id}`}
                      data-testid={`link-poc-${p.id}`}
                      className="flex items-center gap-3 px-4 py-3 hover:bg-secondary/60 focus-visible:bg-secondary/60 outline-none"
                    >
                      <Avatar name={name} email={p.email} />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">
                          {name || p.email}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {p.email}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <NoContacts total={d.totalContacts} />
          )}
          <OffsetPager
            scope="contacts"
            offset={d.contactOffset}
            limit={d.contactLimit}
            total={d.totalContacts}
            shown={d.contacts.length}
            busy={q.isFetching}
            onOffset={setOffset}
          />
        </section>
      </div>
    );
  }
  return (
    <div className="rise space-y-5">
      <Link
        href="/companies"
        data-testid="link-back-companies"
        className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" /> All companies
      </Link>
      {body}
    </div>
  );
}

function NoContacts({ total }: { total: number }) {
  if (total === 0)
    return (
      <EmptyState
        title="No contacts yet"
        body="This company exists but has no stored contacts. That is expected for companies added directly; it does not mean the company is missing."
      />
    );
  return (
    <EmptyState
      title="No contacts on this page"
      body="Try the previous page."
    />
  );
}
