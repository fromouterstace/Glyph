import { useState } from 'react';
import { ArrowUpRight, Plus, Trash2 } from 'lucide-react';
import {
  CompanySocialLinkPlatform,
  type Company,
  type CompanyProfileInput,
  type CompanySocialLink,
} from '@workspace/api-client-react';
import { Caveat } from '@/components/bits';
import { safeHref } from '@/components/contact-profile';

export const PLATFORM_LABEL: Record<CompanySocialLinkPlatform, string> = {
  linkedin: 'LinkedIn',
  x: 'X',
  facebook: 'Facebook',
  instagram: 'Instagram',
  youtube: 'YouTube',
};
const PLATFORMS = Object.values(CompanySocialLinkPlatform);
const MAX_LINKS = 5;

export function sinceLabel(days: number | null) {
  if (days === null) return 'No stored correspondence';
  if (days === 0) return 'Last stored contact today';
  return `${days} ${days === 1 ? 'day' : 'days'} since last stored contact`;
}

export function companyToInput(c: Company): CompanyProfileInput {
  return {
    name: c.name,
    // A suggested website is domain-derived; leaving it blank keeps it suggested.
    website: c.websiteSuggested ? '' : c.website,
    socialLinks: c.socialLinks.map((l) => ({ ...l })),
  };
}

/** Client-side pre-check only; the server is authoritative (including platform hosts). */
export function httpsProblem(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return 'must be a full https:// address';
  }
  if (u.protocol !== 'https:') return 'must start with https://';
  if (u.username || u.password)
    return 'must not include a username or password';
  if (u.port) return 'must not include a port';
  return null;
}

export function validateInput(f: CompanyProfileInput): string | null {
  if (!f.name.trim()) return 'Company name is required.';
  if (f.name.length > 200) return 'Company name is too long.';
  const site = f.website.trim();
  const siteErr = site ? httpsProblem(site) : null;
  if (siteErr) return `Website ${siteErr}.`;
  const seen = new Set<string>();
  for (const l of f.socialLinks) {
    const label = PLATFORM_LABEL[l.platform];
    if (seen.has(l.platform)) return `Only one ${label} profile can be saved.`;
    seen.add(l.platform);
    const err = httpsProblem(l.url.trim());
    if (err) return `${label} link ${err}.`;
  }
  return null;
}

export function toPayload(f: CompanyProfileInput): CompanyProfileInput {
  return {
    name: f.name.trim(),
    website: f.website.trim(),
    socialLinks: f.socialLinks.map((l) => ({
      platform: l.platform,
      url: l.url.trim(),
    })),
  };
}

/** Matches every companies list and detail query variant. */
export function isCompanyQueryKey(key: readonly unknown[]) {
  return String(key[0] ?? '').startsWith('/api/glyph/companies');
}

export function CompanyLinks({ company: c }: { company: Company }) {
  const site = safeHref(c.website);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-muted-foreground">
      {site ? (
        <a
          href={site}
          target="_blank"
          rel="noopener noreferrer"
          data-testid={`link-company-website-${c.id}`}
          className="inline-flex items-center gap-0.5 text-foreground/80 underline-offset-4 hover:text-primary hover:underline"
        >
          {c.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}
          <ArrowUpRight className="size-3" />
        </a>
      ) : (
        <span>No website saved</span>
      )}
      {site && c.websiteSuggested && (
        <span
          data-testid={`status-website-suggested-${c.id}`}
          className="rounded-sm border border-dashed border-border px-1 text-[9px] uppercase tracking-wider"
          title="Derived from the email domain. Not verified."
        >
          suggested
        </span>
      )}
      {c.socialLinks.map((l, i) => {
        const href = safeHref(l.url);
        return href ? (
          <a
            key={`${l.platform}-${i}`}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            data-testid={`link-company-social-${l.platform}-${i}`}
            className="inline-flex items-center gap-0.5 underline-offset-4 hover:text-primary hover:underline"
          >
            {PLATFORM_LABEL[l.platform]}
            <ArrowUpRight className="size-3" />
          </a>
        ) : null;
      })}
    </div>
  );
}

export function CompanyCaveat() {
  return (
    <Caveat>
      Days since last contact count only correspondence Glyph has stored for
      this domain. Mail outside Glyph is not included, and nothing here shows
      that anyone read a message. Salesforce Leads appear as read-only company
      points of contact and do not become sendable Glyph Contacts. Salesforce
      websites and company social links come only from readable Salesforce
      fields; suggested websites from email domains are unverified.
    </Caveat>
  );
}

const field =
  'w-full rounded-sm border border-border bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';

export function CompanyEditor(props: {
  company: Company;
  value: CompanyProfileInput;
  onChange: (v: CompanyProfileInput) => void;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
  error: string | null;
}) {
  const { value: f, onChange, company: c } = props;
  const [touched, setTouched] = useState(false);
  const invalid = validateInput(f);
  const setLink = (i: number, patch: Partial<CompanySocialLink>) =>
    onChange({
      ...f,
      socialLinks: f.socialLinks.map((l, j) =>
        j === i ? { ...l, ...patch } : l,
      ),
    });
  return (
    <form
      className="space-y-4 border border-border bg-card p-4"
      data-testid="form-company"
      onSubmit={(e) => {
        e.preventDefault();
        setTouched(true);
        if (!invalid) props.onSave();
      }}
    >
      <fieldset
        disabled={props.saving}
        className="space-y-4"
        data-testid="fieldset-company"
      >
        <label className="block space-y-1">
          <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Company name
          </span>
          <input
            className={field}
            value={f.name}
            maxLength={200}
            onChange={(e) => onChange({ ...f, name: e.target.value })}
            data-testid="input-company-name"
          />
        </label>
        <label className="block space-y-1">
          <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Website
          </span>
          <input
            className={field}
            value={f.website}
            maxLength={500}
            placeholder={
              c.websiteSuggested
                ? `Leave blank to keep suggested ${c.website}`
                : 'https://'
            }
            onChange={(e) => onChange({ ...f, website: e.target.value })}
            data-testid="input-company-website"
          />
          <span className="block text-[11px] text-muted-foreground">
            https:// only. Clear this field to return to the domain-derived
            suggestion.
          </span>
        </label>
        <fieldset className="space-y-2">
          <legend className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Social profiles ({f.socialLinks.length}/{MAX_LINKS})
          </legend>
          {f.socialLinks.map((l, i) => (
            <div
              key={i}
              className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-2"
            >
              <select
                className={`${field} min-w-0`}
                value={l.platform}
                onChange={(e) =>
                  setLink(i, {
                    platform: e.target.value as CompanySocialLinkPlatform,
                  })
                }
                data-testid={`select-social-platform-${i}`}
                aria-label="Platform"
              >
                {PLATFORMS.map((p) => (
                  <option key={p} value={p}>
                    {PLATFORM_LABEL[p]}
                  </option>
                ))}
              </select>
              <button
                type="button"
                aria-label="Remove link"
                onClick={() =>
                  onChange({
                    ...f,
                    socialLinks: f.socialLinks.filter((_, j) => j !== i),
                  })
                }
                data-testid={`button-remove-social-${i}`}
                className="rounded-sm border border-border px-2 text-muted-foreground hover:border-destructive hover:text-destructive"
              >
                <Trash2 className="size-3.5" />
              </button>
              <input
                className={`${field} col-span-2 min-w-0`}
                type="url"
                value={l.url}
                maxLength={500}
                placeholder="https://"
                onChange={(e) => setLink(i, { url: e.target.value })}
                data-testid={`input-social-url-${i}`}
                aria-label={`${PLATFORM_LABEL[l.platform]} URL`}
              />
            </div>
          ))}
          <button
            type="button"
            disabled={f.socialLinks.length >= MAX_LINKS}
            onClick={() =>
              onChange({
                ...f,
                socialLinks: [
                  ...f.socialLinks,
                  { platform: 'linkedin', url: '' },
                ],
              })
            }
            data-testid="button-add-social"
            className="inline-flex items-center gap-1 rounded-sm border border-dashed border-border px-2.5 py-1 text-xs hover:border-foreground/40 disabled:opacity-40"
          >
            <Plus className="size-3.5" /> Add https:// profile you have checked
          </button>
        </fieldset>
      </fieldset>
      {((touched && invalid) || props.error) && (
        <p
          role="alert"
          className="text-xs text-destructive"
          data-testid="text-company-error"
        >
          {(touched && invalid) || props.error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={props.saving}
          data-testid="button-save-company"
          className="rounded-sm bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {props.saving ? 'Saving' : 'Save'}
        </button>
        <button
          type="button"
          disabled={props.saving}
          onClick={props.onCancel}
          data-testid="button-cancel-company"
          className="rounded-sm border border-border px-3 py-1.5 text-xs font-medium"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
