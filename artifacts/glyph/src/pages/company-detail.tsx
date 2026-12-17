import { useState, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'wouter';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import { Archive, ArrowLeft, Pencil } from 'lucide-react';
import {
  getGetCompanyQueryKey,
  getGetSettingsQueryKey,
  useArchiveCompany,
  useGetCompany,
  useGetSettings,
  useUpdateCompany,
  type CompanyProfileInput,
  type CompanyDetail,
  type SalesforceCompanyContact,
} from '@workspace/api-client-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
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
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { errorText, stamp, usePoll, useSession } from '@/lib/glyph';

function SalesforceContactRow({
  contact: p,
}: {
  contact: SalesforceCompanyContact;
}) {
  return (
    <li
      data-testid={`row-salesforce-poc-${p.id}`}
      className="flex items-start gap-3 px-4 py-3"
    >
      <Avatar name={p.name} email={p.email ?? ''} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">
          {p.name || p.email || 'Unnamed Salesforce Lead'}
        </span>
        {[p.title, p.email, p.phone].map((value, index) =>
          value ? (
            <span
              key={index}
              className="block truncate text-xs text-muted-foreground"
            >
              {value}
            </span>
          ) : null,
        )}
      </span>
      <ReadOnlyTag />
    </li>
  );
}

function companyAllowsEdits(
  data: { company: { canEdit?: boolean } } | undefined,
) {
  return data?.company.canEdit !== false;
}

export default function CompanyDetailPage() {
  const raw = useParams<{ companyId: string }>().companyId ?? '';
  let companyId = raw;
  try {
    companyId = decodeURIComponent(raw).toLowerCase();
  } catch {
    /* keep raw */
  }
  // Keyed by stable company id: edits and offsets reset on company changes.
  return <CompanyLoader key={companyId} companyId={companyId} />;
}

function useCompanyEditor(companyId: string) {
  const { isSignedIn } = useSession();
  const poll = usePoll();
  const qc = useQueryClient();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [offset, setOffset] = useState(0);
  const [edits, setEdits] = useState<CompanyProfileInput | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);

  const settings = useGetSettings({
    query: { enabled: isSignedIn, queryKey: getGetSettingsQueryKey() },
  });
  const accountLocked = !isSignedIn || (settings.data?.readOnly ?? true);

  const params = { offset };
  const q = useGetCompany(companyId, params, {
    query: {
      enabled: isSignedIn && !!companyId,
      refetchInterval: poll,
      queryKey: getGetCompanyQueryKey(companyId, params),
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
  const arch = useArchiveCompany({
    mutation: {
      onSuccess: () => {
        setConfirmArchive(false);
        toast({
          title: 'Company archived',
          description:
            'Hidden from Companies. Contacts and email history are kept.',
        });
        void qc.invalidateQueries({
          predicate: (x) => isCompanyQueryKey(x.queryKey),
        });
        setLocation('/companies');
      },
      onError: (err) => {
        setConfirmArchive(false);
        toast({
          title: 'Archive failed',
          description: errorText(err),
          variant: 'destructive',
        });
      },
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
    confirmArchive,
    setConfirmArchive,
    q,
    upd,
    arch,
    locked,
    status,
    loading,
  };
}

export function CompanyLoader({ companyId }: { companyId: string }) {
  const editor = useCompanyEditor(companyId);
  const { q, status, loading } = editor;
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
        body="No business contacts use this domain. Public mailbox providers are not grouped as companies."
      />
    );
  else if (q.isError || !q.data)
    body = (
      <ErrorState error={errorText(q.error)} onRetry={() => q.refetch()} />
    );
  else body = <CompanyContent data={q.data} editor={editor} />;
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

function CompanyArchiveDialog({
  companyName,
  domain,
  open,
  pending,
  onOpenChange,
  onConfirm,
}: {
  companyName: string;
  domain: string | null;
  open: boolean;
  pending: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (domain: string) => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Archive {companyName}?</AlertDialogTitle>
          <AlertDialogDescription>
            Hides this company from the Companies list. Contacts, emails, and
            engagement history are kept and nothing is physically deleted.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending || !domain}
            onClick={(e) => {
              e.preventDefault();
              if (domain) onConfirm(domain);
            }}
            data-testid="button-confirm-archive-company"
          >
            {pending ? 'Archiving...' : 'Archive company'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function CompanyHeaderActions({
  show,
  locked,
  archiving,
  onEdit,
  onArchive,
}: {
  show: boolean;
  locked: boolean;
  archiving: boolean;
  onEdit: () => void;
  onArchive: () => void;
}) {
  if (!show) return null;
  return (
    <>
      <button
        disabled={locked}
        onClick={onEdit}
        data-testid="button-edit-company"
        aria-label="Edit company"
        title={locked ? 'Read-only' : 'Edit company'}
        className="mt-2 rounded-sm border border-border p-1.5 text-muted-foreground hover:border-foreground/40 hover:text-foreground disabled:opacity-40"
      >
        <Pencil className="size-3.5" />
      </button>
      <button
        disabled={locked || archiving}
        onClick={onArchive}
        data-testid="button-archive-company"
        aria-label="Archive company"
        title={locked ? 'Read-only' : 'Archive company'}
        className="mt-2 rounded-sm border border-border p-1.5 text-muted-foreground hover:border-foreground/40 hover:text-foreground disabled:opacity-40"
      >
        <Archive className="size-3.5" />
      </button>
    </>
  );
}

function CompanyContent({
  data: d,
  editor,
}: {
  data: CompanyDetail;
  editor: ReturnType<typeof useCompanyEditor>;
}) {
  const {
    setOffset,
    edits,
    setEdits,
    saveError,
    setSaveError,
    confirmArchive,
    setConfirmArchive,
    q,
    upd,
    arch,
    locked,
  } = editor;
  const c = d.company;
  return (
    <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
      <div className="space-y-5">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-primary">
            {c.domain ?? 'Salesforce company'}
          </div>
          <div className="mt-1 flex items-start gap-3">
            <h1
              className="font-display text-3xl font-extrabold leading-tight md:text-4xl"
              data-testid="text-company-name"
            >
              {c.name}
            </h1>
            <CompanyHeaderActions
              show={!edits && Boolean(c.domain)}
              locked={locked}
              archiving={arch.isPending}
              onEdit={() => {
                setSaveError(null);
                setEdits(companyToInput(c));
              }}
              onArchive={() => setConfirmArchive(true)}
            />
            {locked && <ReadOnlyTag className="mt-3" />}
          </div>
          <CompanyArchiveDialog
            companyName={c.name}
            domain={c.domain}
            open={confirmArchive}
            pending={arch.isPending}
            onOpenChange={setConfirmArchive}
            onConfirm={(domain) => arch.mutate({ companyId: domain })}
          />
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
                companyId: c.id,
                data: toPayload(edits),
              })
            }
          />
        )}
        <CompanyCaveat />
        <CompanyResearchPanel companyId={c.id} />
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
            {d.totalContacts} Glyph · {d.totalSalesforceContacts} Salesforce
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
          <EmptyState
            title="No Glyph contacts on this page"
            body="Salesforce Leads are listed separately below."
          />
        )}
        <h3 className="border-y border-border px-4 py-2 font-display text-base font-bold">
          Salesforce Lead contacts
        </h3>
        {d.salesforceContacts.length ? (
          <ul className="divide-y divide-border">
            {d.salesforceContacts.map((p) => (
              <SalesforceContactRow key={p.id} contact={p} />
            ))}
          </ul>
        ) : (
          <EmptyState
            title="No Salesforce Leads on this page"
            body="Only available Leads from the connected Salesforce organization appear here."
          />
        )}
        <OffsetPager
          scope="contacts"
          offset={d.contactOffset}
          limit={d.contactLimit}
          total={Math.max(d.totalContacts, d.totalSalesforceContacts)}
          shown={Math.max(d.contacts.length, d.salesforceContacts.length)}
          busy={q.isFetching}
          onOffset={setOffset}
        />
      </section>
    </div>
  );
}
