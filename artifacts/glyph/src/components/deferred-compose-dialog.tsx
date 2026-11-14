import { lazy, Suspense } from 'react';
import type { ComponentProps } from 'react';

const ComposeDialog = lazy(() =>
  import('@/components/compose-dialog').then(({ ComposeDialog }) => ({
    default: ComposeDialog,
  })),
);

type Props = ComponentProps<typeof ComposeDialog>;

export function DeferredComposeDialog(props: Props) {
  return (
    <Suspense
      fallback={
        <div
          role="status"
          className="fixed inset-0 z-50 flex items-center justify-center bg-background/70 text-sm text-muted-foreground"
        >
          Loading composer…
        </div>
      }
    >
      <ComposeDialog {...props} />
    </Suspense>
  );
}
