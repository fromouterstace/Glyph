// Compatibility exports for existing report-enrollment and review consumers.
export {
  EMPTY_SELECTION,
  REPORT_SELECTION_LIMIT,
  eligibleIds,
  pageMatches,
  reportIdentity,
} from '@/lib/salesforce-report-selection';
export { isPreview } from '@/lib/tracking-origin';
export type {
  ChosenReport,
  ListPage,
  QueryView,
  Selection,
  ServedPage,
} from '@/lib/salesforce-report-selection';
export {
  canSubmit,
  useAdminAccess,
  useEnrollmentView,
  useHandlers,
  useRecipients,
  useReports,
} from '@/hooks/use-salesforce-report-enrollment';
export type { View } from '@/hooks/use-salesforce-report-enrollment';
