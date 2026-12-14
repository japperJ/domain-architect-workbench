import { Button } from "./Button";
import { Callout } from "./Callout";

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-3 rounded-lg border border-rule bg-surface px-5 py-8 text-sm text-ink-muted"
    >
      <span
        aria-hidden="true"
        className="draft-spinner h-4 w-4 shrink-0 rounded-full border-2 border-rule-strong border-t-primary"
      />
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({
  title = "Something went wrong",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <Callout tone="error" role="alert" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="font-semibold">{title}</p>
        <p className="mt-1">{message}</p>
      </div>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry} className="shrink-0 self-start sm:self-auto">
          Try again
        </Button>
      ) : null}
    </Callout>
  );
}
