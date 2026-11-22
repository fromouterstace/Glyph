import { useState, type ReactNode } from 'react';
import { FileUp, UserPlus } from 'lucide-react';
import { LeadAddForm } from '@/components/lead-add-form';
import { LeadCsvImport } from '@/components/lead-csv-import';

type Mode = 'add' | 'import' | null;

function Toggle({
  on,
  id,
  disabled,
  icon,
  label,
  onClick,
}: {
  on: boolean;
  id: string;
  disabled: boolean;
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={on}
      disabled={disabled}
      onClick={onClick}
      data-testid={`button-lead-${id}`}
      className={`inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-semibold disabled:opacity-50 ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-secondary'}`}
    >
      {icon} {label}
    </button>
  );
}

/** Lead-only creation: one record by hand or a reviewed CSV batch. */
export function LeadActions({ onChanged }: { onChanged: () => void }) {
  const [mode, setMode] = useState<Mode>(null);
  // A pending write keeps its form mounted so callbacks and cache refresh are not lost.
  const [busy, setBusy] = useState(false);
  const flip = (m: Mode) => {
    if (!busy) setMode(mode === m ? null : m);
  };
  return (
    <>
      <div className="flex flex-wrap gap-2 border-b border-border px-3 py-2">
        <Toggle
          on={mode === 'add'}
          disabled={busy}
          id="add"
          label="Add lead"
          icon={<UserPlus className="size-3.5" />}
          onClick={() => flip('add')}
        />
        <Toggle
          on={mode === 'import'}
          disabled={busy}
          id="import"
          label="Import CSV"
          icon={<FileUp className="size-3.5" />}
          onClick={() => flip('import')}
        />
      </div>
      {mode === 'add' && (
        <LeadAddForm
          onBusyChange={setBusy}
          onCancel={() => setMode(null)}
          onDone={() => {
            setMode(null);
            onChanged();
          }}
        />
      )}
      {mode === 'import' && (
        <LeadCsvImport
          onBusyChange={setBusy}
          onCancel={() => setMode(null)}
          onImported={onChanged}
        />
      )}
    </>
  );
}
