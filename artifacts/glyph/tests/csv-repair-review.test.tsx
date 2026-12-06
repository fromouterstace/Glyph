import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CsvRepairReview } from '@/components/csv-repair-review';
import type { CsvRepairWorkflow } from '@/hooks/csv-repair-types';
import { scanCsvForRepair, csvRepairSuggestions } from '@/lib/csv-repair';
import { repairCsv, repairResponse } from './helpers/csv-repair-fixture';
afterEach(cleanup);
function workflow(): CsvRepairWorkflow {
  const scan = scanCsvForRepair(repairCsv());
  const review = repairResponse();
  return {
    status: 'review',
    scan,
    review,
    proposals: csvRepairSuggestions(scan, review),
    selectedFixes: [],
    error: null,
    revision: 1,
    toggleFix: vi.fn(),
    approveSelected: vi.fn(),
    retryLookup: vi.fn(),
    downloadCsv: vi.fn(),
    dismiss: vi.fn(),
  };
}
it('requires both selected repairs and a separate approval, and invalidates stale approvals', () => {
  const state = workflow();
  const view = render(<CsvRepairReview workflow={state} />);
  const apply = () =>
    screen.getByTestId('button-csv-apply-fixes') as HTMLButtonElement;
  expect(apply().disabled).toBe(true);
  fireEvent.click(screen.getByTestId('checkbox-csv-fix-lead-2'));
  expect(state.toggleFix).toHaveBeenCalledWith('lead-2');
  state.selectedFixes = ['lead-2'];
  view.rerender(<CsvRepairReview workflow={{ ...state }} />);
  expect(apply().disabled).toBe(true);
  fireEvent.click(screen.getByTestId('checkbox-csv-approve'));
  expect(apply().disabled).toBe(false);
  fireEvent.click(apply());
  expect(state.approveSelected).toHaveBeenCalledOnce();
  view.rerender(<CsvRepairReview workflow={{ ...state, revision: 2 }} />);
  expect(apply().disabled).toBe(true);
});
it('makes an unavailable explanation explicit without pretending a model approved anything', () => {
  const state = workflow();
  state.review = {
    ...repairResponse(),
    explanationStatus: 'unavailable',
    explanation: 'Claude unavailable.',
  };
  render(<CsvRepairReview workflow={state} />);
  expect(
    screen.getByTestId('status-csv-explanation-unavailable').textContent,
  ).toContain('unavailable');
  fireEvent.click(screen.getByTestId('button-csv-retry-lookup'));
  expect(state.retryLookup).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByTestId('button-csv-download'));
  expect(state.downloadCsv).toHaveBeenCalledOnce();
});
