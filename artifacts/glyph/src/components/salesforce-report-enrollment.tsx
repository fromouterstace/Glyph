import { useRef, useState } from 'react';
import { useUser } from '@clerk/react';
import {
  isPreview,
  useEnrollmentView,
  useHandlers,
} from '@/components/salesforce-report-enrollment-state';
import {
  AdminGate,
  EnrollForm,
  EnrollOutcome,
  ReportIntro,
  ReportList,
  ReportSearch,
} from '@/components/salesforce-report-enrollment-sections';
import { RecipientPanel } from '@/components/salesforce-report-enrollment-rows';

export {
  REPORT_SELECTION_LIMIT,
  pageMatches,
} from '@/components/salesforce-report-enrollment-state';

export function SalesforceReportSequencePicker({
  sequenceId,
}: {
  sequenceId: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="mb-4 border border-border p-3"
      data-testid="salesforce-report-section"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer text-sm font-semibold">
        Add people from a Salesforce report
      </summary>
      {open && <SalesforceReportEnrollment sequenceId={sequenceId} />}
    </details>
  );
}

export function SalesforceReportEnrollment({
  sequenceId,
}: {
  sequenceId: string;
}) {
  const { user } = useUser();
  return user ? (
    <ReportEnrollment
      key={`${user.id}/${sequenceId}`}
      userId={user.id}
      sequenceId={sequenceId}
    />
  ) : null;
}

function ReportEnrollment({
  userId,
  sequenceId,
}: {
  userId: string;
  sequenceId: string;
}) {
  const searchInput = useRef<HTMLInputElement>(null);
  const v = useEnrollmentView(userId);
  const preview = isPreview();
  const on = useHandlers(v, sequenceId, preview, searchInput);
  const busy = v.enroll.isPending || v.selectingAll;
  if (!v.admin) return <AdminGate access={v.access} />;
  return (
    <div
      className="mt-3 space-y-3 text-sm"
      data-testid="salesforce-report-enrollment"
    >
      <ReportIntro />
      <ReportSearch
        inputRef={searchInput}
        busy={busy}
        fetching={v.reports.isFetching}
        onSearch={on.find}
      />
      <ReportList
        query={v.reports}
        listPage={v.listPage}
        activeId={v.report?.id}
        busy={busy}
        onChoose={on.choose}
        onPage={v.setListPage}
      />
      {v.report && (
        <>
          <RecipientPanel
            report={v.report}
            query={v.recipients}
            data={v.data}
            selected={v.selected}
            busy={busy}
            offset={v.offset}
            canGoBack={v.offsets.length > 1}
            onPage={on.page}
            toggle={on.toggle}
            selectAll={on.selectAll}
            selectAllReport={on.selectAllReport}
            selectingAll={v.selectingAll}
            clear={on.clearSelection}
          />
          <EnrollForm
            count={v.validSelected.length}
            confirmed={v.confirmed}
            busy={busy}
            unavailable={v.unavailable}
            preview={preview}
            onConfirm={on.confirm}
            onSubmit={on.submit}
          />
        </>
      )}
      <EnrollOutcome
        error={v.enroll.isError ? v.enroll.error : null}
        message={v.message}
      />
    </div>
  );
}
