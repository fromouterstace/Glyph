import { SdrAutomationSettings } from '@/components/sdr-automation-settings';
import { SdrDraftDetail } from '@/components/sdr-draft-detail';
import { SdrDraftList } from '@/components/sdr-draft-list';
import { EmptyState } from '@/components/bits';
import { useSdrAutomation } from '@/hooks/use-sdr-automation';

export function SdrOutreachWorkspace({ draftId }: { draftId: string | null }) {
  const automation = useSdrAutomation();
  return (
    <div
      className="grid gap-4 lg:grid-cols-[340px_1fr]"
      data-testid="workspace-outreach"
    >
      <div className="space-y-4">
        <SdrAutomationSettings ctl={automation} />
        <SdrDraftList selectedId={draftId} />
      </div>
      {draftId ? (
        <SdrDraftDetail key={draftId} id={draftId} />
      ) : (
        <section className="border border-border bg-card">
          <EmptyState
            title="Pick a draft to review"
            body="Each draft holds exactly three emails. Edit them, choose recipients from your contacts, preview the resolved copy, approve that revision, then enroll as a separate step."
          />
        </section>
      )}
    </div>
  );
}
