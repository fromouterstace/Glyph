export type DirectorySort = 'name' | 'recent' | 'days';

const options: { value: DirectorySort; label: string }[] = [
  { value: 'name', label: 'Name A–Z' },
  { value: 'recent', label: 'Most recent touch' },
  { value: 'days', label: 'Longest since touch' },
];

export function DirectorySortSelect({
  scope,
  value,
  onChange,
}: {
  scope: 'contacts' | 'companies';
  value: DirectorySort;
  onChange: (value: DirectorySort) => void;
}) {
  return (
    <label className="shrink-0">
      <span className="sr-only">Sort {scope}</span>
      <select
        aria-label={`Sort ${scope}`}
        data-testid={`select-${scope}-sort`}
        value={value}
        onChange={(event) => onChange(event.target.value as DirectorySort)}
        className="h-9 max-w-full rounded-sm border border-border bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
