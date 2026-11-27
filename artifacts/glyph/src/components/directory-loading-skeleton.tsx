export function DirectoryLoadingSkeleton() {
  return (
    <ul className="divide-y divide-border" data-testid="state-loading">
      {Array.from({ length: 6 }).map((_, i) => (
        <li key={i} className="flex gap-3 px-4 py-3">
          <span className="h-3 w-40 animate-pulse rounded-sm bg-muted" />
          <span className="ml-auto h-3 w-24 animate-pulse rounded-sm bg-muted" />
        </li>
      ))}
    </ul>
  );
}
