import { Button } from '@/components/ui/button';

/** Shown beside what an admin page still holds when a reload fails, never instead of it. */
export function ReloadFailedNotice({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      className="flex flex-col items-start gap-300 rounded-200 border border-border-critical bg-surface-critical-faint p-400"
      role="alert"
    >
      <p className="text-body-200 text-foreground-critical">
        This page could not be refreshed, so it may be out of date.
      </p>
      <Button onClick={onRetry} size="sm" variant="secondary">
        Try again
      </Button>
    </div>
  );
}
