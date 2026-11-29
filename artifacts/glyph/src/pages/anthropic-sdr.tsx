import { RefreshCcw } from 'lucide-react';
import type { SdrCatalog } from '@workspace/api-client-react';
import { Caveat, SectionHead } from '@/components/bits';
import { SdrRunDetail } from '@/components/sdr-run-detail';
import {
  ComposerPane,
  HistoryPane,
  SkillPane,
} from '@/components/sdr-workspace';
import { useSdrWorkspace } from '@/hooks/use-sdr-workspace';
import { cn } from '@/lib/utils';

function kicker(count: number, catalog: SdrCatalog | undefined) {
  const rev = catalog ? ` · rev ${catalog.revision.slice(0, 10)}` : '';
  return `Anthropic SDR · ${count} skills${rev}`;
}

function RefreshButton({
  fetching,
  onClick,
}: {
  fetching: boolean;
  onClick: () => void;
}) {
  return (
    <button
      data-testid="button-refresh-all"
      onClick={onClick}
      className="inline-flex items-center gap-1 rounded-sm border border-border px-2.5 py-1.5 text-xs hover:border-foreground/40"
    >
      <RefreshCcw className={cn('size-3', fetching && 'animate-spin')} />
      Refresh
    </button>
  );
}

function LibraryNotice({ notice }: { notice: string | undefined }) {
  return (
    <>
      {notice && (
        <div data-testid="text-server-notice">
          <Caveat>{notice}</Caveat>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Claude considers all 88 skills for each request and loads up to six
        relevant workflows. Outreach prioritizes research, buyer fit,
        personalization and email sequences. Your selected skill is a starting
        point, not a restriction; the result lists the instructions loaded.
        Selection and drafting both use AI credits. Every skill runs in
        supplied-data draft mode. Skills that expect live integrations or
        professional advice (legal, tax, finance) work only from the context you
        provide and do not replace a qualified review.
      </p>
    </>
  );
}

export default function AnthropicSdrPage() {
  const w = useSdrWorkspace();
  const skill = w.skillsById.get(w.draft.skillId);
  return (
    <div className="space-y-5">
      <SectionHead
        kicker={kicker(w.skills.length, w.skillsQ.data)}
        title="Draft with the skill library"
        right={<RefreshButton fetching={w.fetching} onClick={w.refreshAll} />}
      />
      <LibraryNotice notice={w.skillsQ.data?.notice} />
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <SkillPane
          q={w.skillsQ}
          skills={w.skills}
          selectedId={w.draft.skillId}
          onSelect={(id) => w.setDraft({ ...w.draft, skillId: id })}
        />
        <div className="space-y-4">
          <ComposerPane
            skill={skill}
            draft={w.draft}
            setDraft={w.setDraft}
            composerKey={`${w.draft.skillId}-${w.nonce}`}
            onCreated={(run) => w.openRun(run.id)}
          />
          {w.selectedRun && (
            <SdrRunDetail
              runId={w.selectedRun}
              skillName={(id) => w.skillsById.get(id)?.name}
              onRetryAsNew={w.retryAsNew}
            />
          )}
          <HistoryPane
            q={w.runsQ}
            runs={w.runs}
            pending={w.pending}
            skillsById={w.skillsById}
            selectedRun={w.selectedRun}
            onOpen={w.openRun}
          />
        </div>
      </div>
    </div>
  );
}
