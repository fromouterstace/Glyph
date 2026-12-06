import type { SalesforceCsvRepairReview } from '@workspace/api-client-react';
import type { CsvRepairProposal, CsvRepairScan } from '@/lib/csv-repair';

export type CsvRepairWorkflow = {
  status:
    'idle' | 'scanning' | 'lookup' | 'review' | 'applying' | 'ready' | 'error';
  scan: CsvRepairScan | null;
  review: SalesforceCsvRepairReview | null;
  proposals: CsvRepairProposal[];
  selectedFixes: string[];
  error: string | null;
  revision: number;
  toggleFix: (id: string) => void;
  approveSelected: () => Promise<void>;
  retryLookup: () => Promise<void>;
  downloadCsv: () => void;
  dismiss: () => void;
};
