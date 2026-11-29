import { useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Loader2, Search } from 'lucide-react';
import {
  getListSdrRunsQueryKey,
  getGetSdrRunQueryKey,
  useCreateSdrRun,
  type SdrRun,
  type SdrSkill,
} from '@workspace/api-client-react';
import { EmptyState, ErrorState } from '@/components/bits';
import { RunStatus } from '@/components/sdr-run-detail';
import { errorText, stamp } from '@/lib/glyph';
import {
  filterSkills,
  inputFingerprint,
  isAmbiguousFailure,
  newRequestKey,
  normalizeDomain,
  PLUGIN_LABEL,
  PROMPT_MAX,
  PROMPT_MIN,
  safeSourceUrl,
} from '@/lib/sdr';
import { cn } from '@/lib/utils';

type PluginFilter = SdrSkill['plugin'] | 'all';

export function SkillBrowser({
  skills,
  selectedId,
  onSelect,
}: {
  skills: SdrSkill[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const [plugin, setPlugin] = useState<PluginFilter>('all');
  const [term, setTerm] = useState('');
  const shown = useMemo(
    () => filterSkills(skills, plugin, term),
    [skills, plugin, term],
  );
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: skills.length };
    for (const s of skills) c[s.plugin] = (c[s.plugin] ?? 0) + 1;
    return c;
  }, [skills]);
  const filters: PluginFilter[] = [
    'all',
    'sales',
    'marketing',
    'small-business',
  ];
  return (
    <section
      className="flex min-h-0 flex-col border border-border bg-card"
      data-testid="panel-skills"
    >
      <div className="space-y-2 border-b border-border p-3">
        <label className="flex items-center gap-2 rounded-sm border border-input bg-background px-2 py-1.5">
          <Search className="size-3.5 text-muted-foreground" />
          <input
            type="search"
            data-testid="input-skill-search"
            aria-label="Search skills"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Search skills"
            className="w-full bg-transparent text-sm outline-none"
          />
        </label>
        <div className="flex flex-wrap gap-1">
          {filters.map((f) => (
            <button
              key={f}
              data-testid={`button-plugin-${f}`}
              aria-pressed={plugin === f}
              onClick={() => setPlugin(f)}
              className={cn(
                'rounded-sm border px-2 py-0.5 text-[11px]',
                plugin === f
                  ? 'border-foreground bg-foreground text-background'
                  : 'border-border hover:border-foreground/40',
              )}
            >
              {f === 'all' ? 'All' : PLUGIN_LABEL[f]}{' '}
              <span className="font-mono opacity-70">{counts[f] ?? 0}</span>
            </button>
          ))}
        </div>
      </div>
      <ul className="max-h-[520px] overflow-auto" data-testid="list-skills">
        {shown.length === 0 && (
          <li
            className="p-4 text-sm text-muted-foreground"
            data-testid="state-skills-empty"
          >
            No skills match "{term}". Clear the search or pick another plugin.
          </li>
        )}
        {shown.map((s) => (
          <li key={s.id}>
            <button
              data-testid={`button-skill-${s.id}`}
              aria-pressed={selectedId === s.id}
              onClick={() => onSelect(s.id)}
              className={cn(
                'w-full border-b border-border/60 px-3 py-2 text-left hover:bg-muted/60',
                selectedId === s.id && 'bg-accent/60',
              )}
            >
              <div className="flex items-baseline gap-2">
                <span className="text-sm font-medium">{s.name}</span>
                <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                  {PLUGIN_LABEL[s.plugin]}
                </span>
              </div>
              <p className="line-clamp-2 text-xs text-muted-foreground">
                {s.description}
              </p>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SkillCard({ skill }: { skill: SdrSkill }) {
  const href = safeSourceUrl(skill.sourceUrl);
  return (
    <div
      className="space-y-1 border-b border-border pb-3"
      data-testid="panel-selected-skill"
    >
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 className="font-display text-lg font-bold">
          Starting point: {skill.name}
        </h2>
        <span className="font-mono text-[10px] text-muted-foreground">
          {skill.plugin}/{skill.id} · {skill.mode}
        </span>
      </div>
      <p className="text-sm text-muted-foreground">{skill.description}</p>
      {href && (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="link-skill-source"
          className="inline-flex items-center gap-1 text-xs text-primary underline-offset-4 hover:underline"
        >
          Source: {skill.path} <ExternalLink className="size-3" />
        </a>
      )}
    </div>
  );
}

export type Draft = { skillId: string; prompt: string; domain: string };

export function Composer({
  skill,
  draft,
  setDraft,
  onCreated,
}: {
  skill: SdrSkill;
  draft: Draft;
  setDraft: (d: Draft) => void;
  onCreated: (run: SdrRun) => void;
}) {
  const qc = useQueryClient();
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keyRef = useRef<{ fp: string; key: string } | null>(null);
  const create = useCreateSdrRun();
  const len = draft.prompt.trim().length;
  const valid = len >= PROMPT_MIN && draft.prompt.length <= PROMPT_MAX;

  function submit() {
    if (!valid || !consent || create.isPending) return;
    setError(null);
    const fp = inputFingerprint(skill.id, draft.prompt, draft.domain);
    if (!keyRef.current || keyRef.current.fp !== fp)
      keyRef.current = { fp, key: newRequestKey() };
    const domain = normalizeDomain(draft.domain);
    create.mutate(
      {
        data: {
          skillId: skill.id,
          prompt: draft.prompt,
          ...(domain ? { companyDomain: domain } : {}),
          confirmed: true,
          requestKey: keyRef.current.key,
        },
      },
      {
        onSuccess: (run) => {
          keyRef.current = null;
          setConsent(false);
          qc.setQueryData(getGetSdrRunQueryKey(run.id), run);
          void qc.invalidateQueries({ queryKey: getListSdrRunsQueryKey() });
          onCreated(run);
        },
        onError: (err) => {
          if (!isAmbiguousFailure(err)) keyRef.current = null;
          setError(
            errorText(err) +
              (isAmbiguousFailure(err)
                ? ' Retrying with the same input reuses this request, so it will not queue twice.'
                : ''),
          );
        },
      },
    );
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      data-testid="form-sdr-run"
    >
      <label className="block space-y-1">
        <span className="flex justify-between text-xs font-medium">
          Task and context
          <span
            className={cn(
              'font-mono text-[10px]',
              !valid && len > 0 ? 'text-destructive' : 'text-muted-foreground',
            )}
            data-testid="text-prompt-count"
          >
            {draft.prompt.length}/{PROMPT_MAX}
          </span>
        </span>
        <textarea
          data-testid="input-prompt"
          value={draft.prompt}
          maxLength={PROMPT_MAX}
          rows={8}
          onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
          placeholder="Describe the task and paste the facts Claude should work from: prospect role, notes, prior thread excerpts, product positioning."
          className="w-full rounded-sm border border-input bg-background p-2 text-sm outline-none focus:border-primary"
        />
        {len > 0 && len < PROMPT_MIN && (
          <span className="text-[11px] text-destructive">
            At least {PROMPT_MIN} characters.
          </span>
        )}
      </label>
      <label className="block space-y-1">
        <span className="text-xs font-medium">
          Existing company domain (optional)
        </span>
        <input
          data-testid="input-company-domain"
          value={draft.domain}
          maxLength={253}
          onChange={(e) => setDraft({ ...draft, domain: e.target.value })}
          placeholder="harborline.co"
          className="w-full rounded-sm border border-input bg-background px-2 py-1.5 font-mono text-sm outline-none focus:border-primary"
        />
        <span className="block text-[11px] text-muted-foreground">
          Adds only public findings already saved on that company in Glyph. No
          new browsing, mailbox, or CRM reads happen.
        </span>
      </label>
      <label className="flex items-start gap-2 border border-border bg-muted/40 p-2.5 text-xs">
        <input
          type="checkbox"
          data-testid="checkbox-consent"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-0.5 accent-[hsl(var(--primary))]"
        />
        <span>
          Send this context to Claude (Anthropic) and use usage credits. The run
          is draft-only: no tools, no sends, no actions.
        </span>
      </label>
      {error && (
        <p
          className="border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive"
          data-testid="text-create-error"
        >
          {error}
        </p>
      )}
      <button
        type="submit"
        data-testid="button-start-run"
        disabled={!valid || !consent || create.isPending}
        className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
      >
        {create.isPending && <Loader2 className="size-3.5 animate-spin" />}
        Start draft run
      </button>
    </form>
  );
}

export function History({
  runs,
  skillsById,
  selectedRun,
  onOpen,
}: {
  runs: SdrRun[];
  skillsById: Map<string, SdrSkill>;
  selectedRun: string | null;
  onOpen: (id: string) => void;
}) {
  if (runs.length === 0)
    return (
      <EmptyState
        title="No runs yet"
        body="Pick a skill, add context, and start a draft run. Results stay here across reloads."
      />
    );
  return (
    <ul className="divide-y divide-border" data-testid="list-runs">
      {runs.map((r) => (
        <li key={r.id}>
          <button
            data-testid={`button-run-${r.id}`}
            onClick={() => onOpen(r.id)}
            className={cn(
              'flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-muted/60',
              selectedRun === r.id && 'bg-accent/60',
            )}
          >
            <RunStatus status={r.status} />
            <span className="min-w-0 flex-1 truncate">
              <span className="font-medium">
                {skillsById.get(r.skillId)?.name ?? r.skillId}
              </span>{' '}
              <span className="text-muted-foreground">
                {r.prompt.slice(0, 80)}
              </span>
            </span>
            <span className="font-mono text-[10px] text-muted-foreground">
              {stamp(r.createdAt)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Skeleton({
  rows,
  h,
  testId,
}: {
  rows: number;
  h: string;
  testId: string;
}) {
  return (
    <div className="space-y-1.5 p-3" data-testid={testId}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className={cn('animate-pulse bg-muted', h)} />
      ))}
    </div>
  );
}

type QueryState = {
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => Promise<unknown>;
};

export function SkillPane({
  q,
  skills,
  selectedId,
  onSelect,
}: {
  q: QueryState;
  skills: SdrSkill[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  if (q.isLoading)
    return (
      <div className="border border-border bg-card">
        <Skeleton rows={8} h="h-9" testId="state-skills-loading" />
      </div>
    );
  if (q.isError)
    return (
      <ErrorState error={errorText(q.error)} onRetry={() => q.refetch()} />
    );
  if (skills.length === 0)
    return (
      <EmptyState
        title="No skills available"
        body="The library returned no skills. Refresh to try again."
      />
    );
  return (
    <SkillBrowser
      skills={skills}
      selectedId={selectedId || null}
      onSelect={onSelect}
    />
  );
}

export function ComposerPane({
  skill,
  draft,
  setDraft,
  composerKey,
  onCreated,
}: {
  skill: SdrSkill | undefined;
  draft: Draft;
  setDraft: (d: Draft) => void;
  composerKey: string;
  onCreated: (run: SdrRun) => void;
}) {
  if (!skill)
    return (
      <section className="border border-border bg-card p-4">
        <p
          className="py-6 text-center text-sm text-muted-foreground"
          data-testid="state-no-skill"
        >
          {draft.skillId
            ? `Skill "${draft.skillId}" is no longer in the library. Pick another.`
            : 'Select a skill to write a task.'}
        </p>
      </section>
    );
  return (
    <section className="space-y-3 border border-border bg-card p-4">
      <SkillCard skill={skill} />
      <Composer
        key={composerKey}
        skill={skill}
        draft={draft}
        setDraft={setDraft}
        onCreated={onCreated}
      />
    </section>
  );
}

function HistoryBody({
  q,
  runs,
  skillsById,
  selectedRun,
  onOpen,
}: {
  q: QueryState;
  runs: SdrRun[];
  skillsById: Map<string, SdrSkill>;
  selectedRun: string | null;
  onOpen: (id: string) => void;
}) {
  if (q.isLoading)
    return <Skeleton rows={4} h="h-7" testId="state-runs-loading" />;
  if (q.isError)
    return (
      <div className="p-3">
        <ErrorState error={errorText(q.error)} onRetry={() => q.refetch()} />
      </div>
    );
  return (
    <History
      runs={runs}
      skillsById={skillsById}
      selectedRun={selectedRun}
      onOpen={onOpen}
    />
  );
}

export function HistoryPane(props: {
  q: QueryState;
  runs: SdrRun[];
  pending: number;
  skillsById: Map<string, SdrSkill>;
  selectedRun: string | null;
  onOpen: (id: string) => void;
}) {
  const inProgress = props.pending ? ` · ${props.pending} in progress` : '';
  return (
    <section className="border border-border bg-card">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <h2 className="text-sm font-semibold">History</h2>
        <span className="font-mono text-[10px] text-muted-foreground">
          newest 50{inProgress}
        </span>
      </div>
      <HistoryBody {...props} />
    </section>
  );
}
