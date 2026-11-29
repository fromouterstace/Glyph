import { useState, type FormEvent } from 'react';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import {
  getGetSettingsQueryKey,
  useCreateCompany,
  useGetSettings,
  type Company,
} from '@workspace/api-client-react';
import { isCompanyQueryKey } from '@/components/company-profile';
import { errorText, useSession } from '@/lib/glyph';

const FIELD =
  'w-full rounded-sm border border-border bg-background px-2.5 py-1.5 text-sm outline-none focus:border-foreground/50';

/** Lowercases, strips scheme, path and leading "www." so a pasted URL works. */
export function normalizeDomain(raw: string): string {
  let d = raw.trim().toLowerCase();
  d = d.replace(/^[a-z]+:\/\//, '').split(/[/?#]/)[0] ?? '';
  return d.replace(/^www\./, '');
}

export function domainProblem(domain: string): string | null {
  if (!domain) return 'Enter a business domain.';
  if (domain.length < 3 || domain.length > 253)
    return 'Domain must be 3 to 253 characters.';
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain))
    return 'Use a bare domain such as harbor.example.';
  return null;
}

function useCreateController(onDone: () => void) {
  const qc = useQueryClient();
  const [created, setCreated] = useState<Company | null>(null);
  const [error, setError] = useState<string | null>(null);
  const create = useCreateCompany({
    mutation: {
      onSuccess: (company) => {
        setError(null);
        setCreated(company);
        onDone();
        // Every list page/search/sort plus any cached detail for this domain.
        void qc.invalidateQueries({
          predicate: (x) => isCompanyQueryKey(x.queryKey),
        });
      },
      onError: (e) => setError(errorText(e)),
    },
  });
  return { created, setCreated, error, setError, create };
}

export function CreateCompany() {
  const { isSignedIn } = useSession();
  const settings = useGetSettings({
    query: { enabled: isSignedIn, queryKey: getGetSettingsQueryKey() },
  });
  const locked = !isSignedIn || (settings.data?.readOnly ?? true);
  const [open, setOpen] = useState(false);
  const [domain, setDomain] = useState('');
  const [name, setName] = useState('');
  const ctl = useCreateController(() => {
    setOpen(false);
    setDomain('');
    setName('');
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const d = normalizeDomain(domain);
    const problem =
      domainProblem(d) ?? (name.trim() ? null : 'Enter a company name.');
    if (problem) return ctl.setError(problem);
    ctl.setError(null);
    ctl.create.mutate({ data: { domain: d, name: name.trim() } });
  };

  return (
    <div className="space-y-3">
      {!open && (
        <button
          disabled={locked}
          title={locked ? 'Read-only' : 'Add a company'}
          onClick={() => {
            ctl.setCreated(null);
            ctl.setError(null);
            setOpen(true);
          }}
          data-testid="button-open-create-company"
          className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-40"
        >
          <Plus className="size-3.5" /> Add company
        </button>
      )}
      {open && !locked && (
        <form
          onSubmit={submit}
          data-testid="form-create-company"
          className="rise space-y-3 border border-border bg-card p-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-mono uppercase tracking-wider text-muted-foreground">
                Domain
              </span>
              <input
                value={domain}
                maxLength={253}
                onChange={(e) => setDomain(e.target.value)}
                placeholder="harbor.example"
                data-testid="input-company-domain"
                className={FIELD}
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-mono uppercase tracking-wider text-muted-foreground">
                Name
              </span>
              <input
                value={name}
                maxLength={200}
                onChange={(e) => setName(e.target.value)}
                placeholder="Harbor Studio"
                data-testid="input-company-name"
                className={FIELD}
              />
            </label>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Creates the company record only. No contacts are added and no email
            is sent. Public mailbox domains are rejected.
          </p>
          {ctl.error && (
            <p
              role="alert"
              data-testid="text-create-company-error"
              className="text-xs text-destructive"
            >
              {ctl.error}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={ctl.create.isPending}
              data-testid="button-submit-create-company"
              className="rounded-sm bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-40"
            >
              {ctl.create.isPending ? 'Creating' : 'Create company'}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              data-testid="button-cancel-create-company"
              className="rounded-sm border border-border px-3 py-1.5 text-xs"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      {ctl.created && (
        <p
          role="status"
          data-testid="text-company-created"
          className="rise border-l-2 border-primary bg-secondary/50 px-3 py-2 text-xs"
        >
          Created{' '}
          <Link
            href={`/companies/${encodeURIComponent(ctl.created.domain)}`}
            data-testid="link-created-company"
            className="font-semibold text-primary hover:underline"
          >
            {ctl.created.name}
          </Link>{' '}
          <span className="font-mono text-muted-foreground">
            {ctl.created.domain}
          </span>
          . It has {ctl.created.contactCount} contacts until you add some.
        </p>
      )}
    </div>
  );
}
