import { useEffect, useState } from 'react';
import {
  getListAnthropicSkillRunsQueryKey,
  useListAnthropicSkillRuns,
  useListAnthropicSkills,
  useRunAnthropicSkill,
  type AnthropicSkill,
  type AnthropicSkillRun,
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { Search, Sparkles } from 'lucide-react';
import { Caveat, EmptyState, ErrorState, SectionHead } from '@/components/bits';
import { errorText, stamp } from '@/lib/glyph';

const PLUGINS = [
  { id: 'sales', label: 'Sales' },
  { id: 'marketing', label: 'Marketing' },
  { id: 'small-business', label: 'Small business' },
] as const;

function pluginLabel(plugin: string) {
  return PLUGINS.find((item) => item.id === plugin)?.label ?? plugin;
}

function runStatusLabel(run: AnthropicSkillRun) {
  return run.status === 'running' && !run.startedAt ? 'Queued' : run.status;
}

function SkillDirectory({
  skills,
  selectedId,
  search,
  plugin,
  onSearch,
  onPlugin,
  onSelect,
}: {
  skills: AnthropicSkill[];
  selectedId: string;
  search: string;
  plugin: string;
  onSearch: (value: string) => void;
  onPlugin: (value: string) => void;
  onSelect: (skill: AnthropicSkill) => void;
}) {
  const filtered = skills.filter((skill) => {
    const query = search.trim().toLowerCase();
    const matchesQuery =
      !query ||
      `${skill.name} ${skill.description} ${skill.id}`
        .toLowerCase()
        .includes(query);
    return matchesQuery && (!plugin || skill.plugin === plugin);
  });
  return (
    <aside
      className="border border-border bg-card"
      aria-label="Skill directory"
    >
      <div className="border-b border-border p-3">
        <label className="sr-only" htmlFor="skill-search">
          Search skills
        </label>
        <div className="flex items-center gap-2 border border-border px-3">
          <Search className="size-4 text-muted-foreground" aria-hidden />
          <input
            id="skill-search"
            className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none"
            placeholder="Search 88 skills"
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            data-testid="input-skill-search"
          />
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => onPlugin('')}
            aria-pressed={!plugin}
            className={`border px-2 py-1 text-[11px] ${!plugin ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground'}`}
          >
            All
          </button>
          {PLUGINS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onPlugin(item.id)}
              aria-pressed={plugin === item.id}
              className={`border px-2 py-1 text-[11px] ${plugin === item.id ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground'}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <ul className="max-h-[34rem] divide-y divide-border overflow-auto">
        {filtered.map((skill) => (
          <li key={skill.id}>
            <button
              type="button"
              onClick={() => onSelect(skill)}
              aria-current={selectedId === skill.id ? 'true' : undefined}
              className={`w-full px-3 py-3 text-left hover:bg-muted/50 ${selectedId === skill.id ? 'bg-muted/70' : ''}`}
              data-testid={`button-skill-${skill.id.replace('/', '-')}`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="font-medium">{skill.name}</span>
                <span className="shrink-0 font-mono text-[9px] uppercase tracking-wide text-muted-foreground">
                  {pluginLabel(skill.plugin)}
                </span>
              </span>
              <span className="mt-1 block line-clamp-2 text-xs leading-5 text-muted-foreground">
                {skill.description}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {!filtered.length && (
        <p className="p-4 text-sm text-muted-foreground">
          No skills match this search.
        </p>
      )}
    </aside>
  );
}

function SkillInstructions({ skill }: { skill: AnthropicSkill }) {
  return (
    <div className="grid gap-4 border border-border bg-card p-4 md:grid-cols-2">
      <div>
        <h3 className="font-mono text-[10px] uppercase tracking-[0.16em] text-primary">
          Inputs from the source
        </h3>
        <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-muted-foreground">
          {skill.inputGuide}
        </p>
      </div>
      <div>
        <h3 className="font-mono text-[10px] uppercase tracking-[0.16em] text-primary">
          Connector mentions in the source
        </h3>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">
          {skill.connectorMentions.length
            ? skill.connectorMentions.join(' · ')
            : 'No connector names were detected in this skill.'}
          {' — '}
          None are connected to this runner. Add source data as text instead.
        </p>
        <h3 className="mt-4 font-mono text-[10px] uppercase tracking-[0.16em] text-primary">
          Pinned source files
        </h3>
        <ul className="mt-2 space-y-1 font-mono text-[10px] text-muted-foreground">
          {skill.sourceFiles.map((file) => (
            <li key={file}>{file}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function RunResult({
  run,
  onRetry,
  canRetry,
}: {
  run: AnthropicSkillRun;
  onRetry: () => void;
  canRetry: boolean;
}) {
  return (
    <section
      className="border border-border bg-card p-4"
      data-testid="section-skill-result"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-medium">{run.skillName}</h3>
          <p className="mt-1 font-mono text-[10px] text-muted-foreground">
            {pluginLabel(run.plugin)} · {stamp(run.createdAt)} ·{' '}
            {runStatusLabel(run)}
          </p>
        </div>
        {run.status === 'failed' && (
          <button
            type="button"
            onClick={onRetry}
            disabled={!canRetry}
            className="border border-primary px-3 py-2 text-xs text-primary hover:bg-primary/10"
            data-testid="button-retry-skill"
          >
            Retry with current text
          </button>
        )}
      </div>
      {run.status === 'completed' ? (
        <pre className="mt-4 max-h-[34rem] overflow-auto whitespace-pre-wrap break-words border-t border-border pt-4 font-sans text-sm leading-6">
          {run.result}
        </pre>
      ) : run.status === 'failed' ? (
        <p className="mt-4 border-t border-border pt-4 text-sm text-destructive">
          {run.failureCode === 'rate_limited'
            ? 'Anthropic is still rate-limiting this request after a safe retry. Wait briefly, then retry with the text still in the form.'
            : run.failureCode === 'run_expired'
              ? 'This run was still queued or running after ten minutes and expired. The server may have restarted. Re-paste the text to retry; Glyph does not save it.'
              : run.failureCode === 'empty_response'
                ? 'The model returned no usable text. No external action was performed. You can retry with the text still in the form.'
                : 'The model service did not return a usable result. No external action was performed. You can retry with the text still in the form.'}
        </p>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground" role="status">
          {run.startedAt
            ? 'Anthropic is processing your supplied text…'
            : 'Waiting for your account’s next run slot…'}
        </p>
      )}
      <p className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">
        Supplied-text mode · no external research or connectors · no email, CRM,
        payment, booking, or public post was performed.
      </p>
      <p className="mt-2 text-xs text-muted-foreground">
        Any evidence or links come only from the text you supplied and are not
        independently verified by Glyph.
      </p>
      <p className="mt-2 font-mono text-[10px] text-muted-foreground">
        Source revision {run.sourceCommit} · {run.sourceFiles.length} source
        files loaded
      </p>
    </section>
  );
}

function canRetryRun(
  run: AnthropicSkillRun | null,
  selected: AnthropicSkill | undefined,
  input: string,
  isPending: boolean,
) {
  return Boolean(
    run &&
    selected &&
    run.status === 'failed' &&
    run.plugin === selected.plugin &&
    run.skillId === selected.id.split('/')[1] &&
    input.trim() &&
    !isPending,
  );
}

function SkillEditor({
  selected,
  skillCount,
  input,
  onInput,
  activeRun,
  isPending,
  error,
  onRun,
}: {
  selected?: AnthropicSkill;
  skillCount: number;
  input: string;
  onInput: (value: string) => void;
  activeRun: AnthropicSkillRun | null;
  isPending: boolean;
  error: unknown;
  onRun: () => void;
}) {
  if (!selected)
    return (
      <EmptyState
        title={skillCount ? 'No skills match' : 'No skills available'}
        body={
          skillCount
            ? 'Adjust the search or collection filter.'
            : 'The pinned Anthropic skill library could not be read.'
        }
      />
    );
  return (
    <>
      <section className="border border-border bg-card p-4">
        <div className="flex items-start gap-3">
          <Sparkles
            className="mt-0.5 size-4 shrink-0 text-primary"
            aria-hidden
          />
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
              {pluginLabel(selected.plugin)} · {selected.id}
            </p>
            <h2 className="mt-1 text-lg font-semibold">{selected.name}</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {selected.description}
            </p>
          </div>
        </div>
      </section>
      <SkillInstructions skill={selected} />
      <section className="space-y-3 border border-border bg-card p-4">
        <label
          htmlFor="skill-input"
          className="font-mono text-[10px] uppercase tracking-[0.16em] text-primary"
        >
          Supply the information this workflow needs
        </label>
        <textarea
          id="skill-input"
          value={input}
          onChange={(event) => onInput(event.target.value)}
          maxLength={20_000}
          rows={9}
          placeholder="Paste a brief, notes, draft, or other relevant text. Do not include secrets."
          className="w-full resize-y border border-border bg-background p-3 text-sm leading-6 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          data-testid="textarea-skill-input"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-mono text-[10px] text-muted-foreground">
            {input.length.toLocaleString()} / 20,000 characters · input is not
            saved in run history
          </span>
          <button
            type="button"
            disabled={!input.trim() || isPending}
            onClick={onRun}
            className="bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
            data-testid="button-run-skill"
          >
            {isPending ? 'Submitting…' : 'Run this skill'}
          </button>
        </div>
        <p className="text-xs text-muted-foreground">
          Your text is sent to Glyph’s configured Anthropic service for
          generation and is not saved in run history. Avoid secrets or
          confidential third-party information.
        </p>
        {error !== null && error !== undefined && (
          <p className="text-sm text-destructive" role="alert">
            {errorText(error)}
          </p>
        )}
      </section>
      {activeRun && (
        <RunResult
          run={activeRun}
          onRetry={onRun}
          canRetry={canRetryRun(activeRun, selected, input, isPending)}
        />
      )}
    </>
  );
}

function RunHistory({
  runs,
  isLoading,
  isError,
  error,
  onRetry,
  onSelect,
}: {
  runs: AnthropicSkillRun[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  onSelect: (run: AnthropicSkillRun) => void;
}) {
  return (
    <section className="border border-border bg-card">
      <div className="border-b border-border px-4 py-3">
        <h2 className="font-mono text-[10px] uppercase tracking-[0.16em] text-primary">
          Recent runs
        </h2>
      </div>
      {isError ? (
        <div className="p-4">
          <ErrorState error={errorText(error)} onRetry={onRetry} />
        </div>
      ) : isLoading ? (
        <p className="px-4 py-5 text-sm text-muted-foreground" role="status">
          Loading saved runs…
        </p>
      ) : runs.length ? (
        <ul className="divide-y divide-border">
          {runs.map((run) => (
            <li key={run.id}>
              <button
                type="button"
                onClick={() => onSelect(run)}
                className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-muted/50"
                data-testid={`button-run-history-${run.id}`}
              >
                <span>
                  <span className="block text-sm font-medium">
                    {run.skillName}
                  </span>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {pluginLabel(run.plugin)} · {stamp(run.createdAt)}
                  </span>
                </span>
                <span
                  className={
                    run.status === 'completed'
                      ? 'text-xs text-primary'
                      : run.status === 'failed'
                        ? 'text-xs text-destructive'
                        : 'text-xs text-muted-foreground'
                  }
                >
                  {runStatusLabel(run)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-5 text-sm text-muted-foreground">
          Your queued, running, completed, and failed runs will appear here and
          remain private to this account.
        </p>
      )}
    </section>
  );
}

function SkillWorkspace({
  selected,
  skillCount,
  onHistorySelect,
}: {
  selected?: AnthropicSkill;
  skillCount: number;
  onHistorySelect: (run: AnthropicSkillRun) => void;
}) {
  const queryClient = useQueryClient();
  const history = useListAnthropicSkillRuns();
  const [input, setInput] = useState('');
  const [activeRun, setActiveRun] = useState<AnthropicSkillRun | null>(null);
  const runMutation = useRunAnthropicSkill({
    mutation: {
      onSuccess: async (run) => {
        setActiveRun(run);
        await queryClient.invalidateQueries({
          queryKey: getListAnthropicSkillRunsQueryKey(),
        });
      },
    },
  });
  useEffect(() => {
    if (
      !runMutation.isPending &&
      !history.data?.some((run) => run.status === 'running')
    )
      return;
    const timer = window.setInterval(() => {
      void history.refetch();
    }, 2_000);
    return () => window.clearInterval(timer);
  }, [history.data, history.refetch, runMutation.isPending]);
  useEffect(() => {
    if (!activeRun) return;
    const latest = history.data?.find((run) => run.id === activeRun.id);
    if (
      latest &&
      (latest.status !== activeRun.status ||
        latest.startedAt !== activeRun.startedAt ||
        latest.updatedAt !== activeRun.updatedAt)
    )
      setActiveRun(latest);
  }, [activeRun, history.data]);
  const startRun = () => {
    if (!selected || !input.trim() || runMutation.isPending) return;
    setActiveRun(null);
    runMutation.mutate({
      data: {
        plugin: selected.plugin,
        skillId: selected.id.split('/')[1],
        input: input.trim(),
      },
    });
  };
  const selectHistoryRun = (run: AnthropicSkillRun) => {
    onHistorySelect(run);
    setInput('');
    setActiveRun(run);
  };

  return (
    <div className="min-w-0 space-y-4">
      <SkillEditor
        selected={selected}
        skillCount={skillCount}
        input={input}
        onInput={setInput}
        activeRun={activeRun}
        isPending={runMutation.isPending}
        error={runMutation.error}
        onRun={startRun}
      />
      <RunHistory
        runs={history.data ?? []}
        isLoading={history.isLoading}
        isError={history.isError}
        error={history.error}
        onRetry={() => void history.refetch()}
        onSelect={selectHistoryRun}
      />
    </div>
  );
}

export default function AnthropicSdrPage() {
  const catalog = useListAnthropicSkills();
  const [selectedId, setSelectedId] = useState('');
  const [search, setSearch] = useState('');
  const [plugin, setPlugin] = useState('');
  const skills = catalog.data ?? [];
  const query = search.trim().toLowerCase();
  const visibleSkills = skills.filter((skill) => {
    const matchesQuery =
      !query ||
      `${skill.name} ${skill.description} ${skill.id}`
        .toLowerCase()
        .includes(query);
    return matchesQuery && (!plugin || skill.plugin === plugin);
  });
  const selected =
    visibleSkills.find((skill) => skill.id === selectedId) ?? visibleSkills[0];
  const selectHistoryRun = (run: AnthropicSkillRun) => {
    setSearch('');
    setPlugin('');
    setSelectedId(`${run.plugin}/${run.skillId}`);
  };

  if (catalog.isLoading)
    return (
      <div className="space-y-4">
        <SectionHead kicker="Anthropic workflows" title="Anthropic SDR" />
        <p className="text-sm text-muted-foreground" role="status">
          Loading the pinned skill library…
        </p>
      </div>
    );
  if (catalog.isError)
    return (
      <div className="space-y-4">
        <SectionHead kicker="Anthropic workflows" title="Anthropic SDR" />
        <ErrorState
          error={errorText(catalog.error)}
          onRetry={() => void catalog.refetch()}
        />
      </div>
    );

  return (
    <div className="rise space-y-6">
      <SectionHead
        kicker="Anthropic workflows"
        title="Anthropic SDR"
        right={
          <span className="font-mono text-[10px] text-muted-foreground">
            {skills.length} pinned skills
          </span>
        }
      />
      <Caveat>
        These are Anthropic’s original sales, marketing, and small-business
        workflows. This runner uses only text you provide. It has no access to
        your mailbox, CRM, files, payment tools, browser, or external
        connectors. Review every draft; nothing is sent, posted, booked, paid,
        or changed. Model requests use Replit AI Integrations for Anthropic; no
        API key is needed, and usage is billed to your Replit credits.
      </Caveat>
      <div className="grid gap-4 xl:grid-cols-[minmax(18rem,0.85fr)_minmax(0,1.6fr)]">
        <SkillDirectory
          skills={skills}
          selectedId={selected?.id ?? ''}
          search={search}
          plugin={plugin}
          onSearch={(value) => {
            setSearch(value);
            setSelectedId('');
          }}
          onPlugin={(value) => {
            setPlugin(value);
            setSelectedId('');
          }}
          onSelect={(skill) => setSelectedId(skill.id)}
        />
        <SkillWorkspace
          selected={selected}
          skillCount={skills.length}
          onHistorySelect={selectHistoryRun}
        />
      </div>
    </div>
  );
}
