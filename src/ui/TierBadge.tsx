import { tierLabel, type Tier } from "@/domain/tier";
import { cn } from "./cn";

export function TierBadge({ tier, className }: { tier: Tier; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-rule-strong bg-surface-muted px-2.5 py-0.5 text-xs font-medium text-ink",
        className,
      )}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-primary" />
      {tierLabel(tier)}
    </span>
  );
}

export function OverrideBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-caution-rule bg-caution-surface px-2.5 py-0.5 text-xs font-medium text-caution",
        className,
      )}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-caution" />
      Tier Override
    </span>
  );
}
