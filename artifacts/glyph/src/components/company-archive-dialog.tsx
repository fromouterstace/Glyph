import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Archive } from 'lucide-react';
import { useArchiveCompaniesBefore } from '@workspace/api-client-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { isCompanyQueryKey } from '@/components/company-profile';
import { useToast } from '@/hooks/use-toast';
import { errorText } from '@/lib/glyph';

export function yesterdayDateInput(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function localDayStartIso(dateValue: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue);
  if (!match) return null;
  const d = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    0,
    0,
    0,
    0,
  );
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function ArchiveOldCompaniesButton({
  disabled,
  onArchived,
}: {
  disabled?: boolean;
  onArchived: () => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [cutoffDate, setCutoffDate] = useState(() => yesterdayDateInput());
  const [error, setError] = useState<string | null>(null);
  const archive = useArchiveCompaniesBefore({
    mutation: {
      onSuccess: (result) => {
        setOpen(false);
        setError(null);
        onArchived();
        void qc.invalidateQueries({
          predicate: (x) => isCompanyQueryKey(x.queryKey),
        });
        toast({
          title:
            result.archivedCount > 0
              ? `${result.archivedCount} ${result.archivedCount === 1 ? 'company' : 'companies'} archived`
              : 'No older companies to archive',
          description:
            result.archivedCount > 0
              ? 'Hidden from Companies. Contacts and email history are kept.'
              : 'Every active company has a contact added on or after that date.',
        });
      },
      onError: (err) => setError(errorText(err)),
    },
  });

  const handleOpenChange = (next: boolean) => {
    if (next) {
      setCutoffDate(yesterdayDateInput());
      setError(null);
    }
    setOpen(next);
  };

  const confirm = () => {
    const before = localDayStartIso(cutoffDate);
    if (!before) {
      setError('Pick a valid calendar date.');
      return;
    }
    setError(null);
    archive.mutate({ data: { before } });
  };

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => handleOpenChange(true)}
        data-testid="button-archive-old-companies"
        className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground hover:border-foreground/40 hover:text-foreground disabled:opacity-40"
      >
        <Archive className="size-3.5" /> Archive older companies
      </button>
      <AlertDialog open={open} onOpenChange={handleOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive older companies</AlertDialogTitle>
            <AlertDialogDescription>
              Hide your companies whose contacts were all added before the date
              below from the Companies list. Contacts, emails, and engagement
              history are kept and nothing is physically deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2 py-1">
            <label
              htmlFor="archive-companies-before"
              className="block font-mono text-[11px] uppercase tracking-wider text-muted-foreground"
            >
              Archive companies added before
            </label>
            <input
              id="archive-companies-before"
              type="date"
              value={cutoffDate}
              onChange={(e) => setCutoffDate(e.target.value)}
              data-testid="input-archive-before-date"
              className="w-full rounded-sm border border-border bg-background px-3 py-2 text-sm"
            />
            {error && (
              <p
                className="text-xs text-destructive"
                data-testid="text-archive-companies-error"
              >
                {error}
              </p>
            )}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={archive.isPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={archive.isPending || !cutoffDate}
              onClick={(e) => {
                e.preventDefault();
                confirm();
              }}
              data-testid="button-confirm-archive-old-companies"
            >
              {archive.isPending ? 'Archiving...' : 'Archive companies'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
