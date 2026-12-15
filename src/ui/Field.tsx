import type { ReactNode } from "react";

import { cn } from "./cn";

export interface FieldControlProps {
  id: string;
  "aria-invalid": true | undefined;
  "aria-required": true | undefined;
  "aria-describedby": string | undefined;
}

export function controlClasses(hasError: boolean, extra?: string): string {
  return cn(
    "w-full rounded-md border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
    hasError ? "border-danger" : "border-rule-strong",
    extra,
  );
}

/**
 * Labelled form field with a required/optional marker, optional hint, and an
 * inline error wired through aria-describedby and aria-invalid.
 */
export function Field({
  id,
  label,
  required = false,
  optional = false,
  hint,
  error,
  className,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  optional?: boolean;
  hint?: ReactNode;
  error?: string;
  className?: string;
  children: (control: FieldControlProps) => ReactNode;
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  const marker = required ? "Required" : optional ? "Optional" : null;

  return (
    <div className={className}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <label htmlFor={id} className="text-sm font-medium text-ink">
          {label}
        </label>
        {marker ? (
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
            {marker}
          </span>
        ) : null}
      </div>
      {hint ? (
        <p id={hintId} className="mt-1 text-sm leading-relaxed text-ink-muted">
          {hint}
        </p>
      ) : null}
      <div className="mt-2">
        {children({
          id,
          "aria-invalid": error ? true : undefined,
          "aria-required": required ? true : undefined,
          "aria-describedby": describedBy,
        })}
      </div>
      {error ? (
        <p id={errorId} className="mt-1.5 text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
