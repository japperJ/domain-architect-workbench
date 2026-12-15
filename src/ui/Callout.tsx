import type { ReactNode } from "react";

import { cn } from "./cn";

export type CalloutTone = "info" | "caution" | "error" | "success";

const TONE_CLASSES: Record<CalloutTone, string> = {
  info: "border-rule-strong bg-surface text-ink",
  caution: "border-caution-rule bg-caution-surface text-caution",
  error: "border-danger/40 bg-danger-surface text-danger",
  success: "border-success/40 bg-success-surface text-success",
};

export function Callout({
  tone = "info",
  role,
  ariaLabel,
  className,
  children,
}: {
  tone?: CalloutTone;
  role?: "alert" | "status" | "note";
  ariaLabel?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role={role}
      aria-label={ariaLabel}
      className={cn("rounded-md border px-4 py-3 text-sm leading-relaxed", TONE_CLASSES[tone], className)}
    >
      {children}
    </div>
  );
}
