"use client";

import { useRef, type KeyboardEvent } from "react";

import { cn } from "./cn";

export interface TabItem<T extends string> {
  id: T;
  label: string;
}

/**
 * Accessible view switcher used by the Task Workspace. Implements the WAI-ARIA
 * tabs pattern with roving tabindex and arrow/Home/End keyboard movement.
 */
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  idPrefix,
  className,
}: {
  items: readonly TabItem<T>[];
  value: T;
  onChange(value: T): void;
  ariaLabel: string;
  idPrefix: string;
  className?: string;
}) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % items.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + items.length) % items.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = items.length - 1;
    }
    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    const nextItem = items[nextIndex];
    if (!nextItem) {
      return;
    }
    onChange(nextItem.id);
    buttonRefs.current[nextIndex]?.focus();
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn("flex flex-wrap items-end gap-1 border-b border-rule", className)}
    >
      {items.map((item, index) => {
        const selected = item.id === value;
        return (
          <button
            key={item.id}
            ref={(element) => {
              buttonRefs.current[index] = element;
            }}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${item.id}`}
            aria-selected={selected}
            aria-controls={`${idPrefix}-panel-${item.id}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.id)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={cn(
              "-mb-px inline-flex items-center gap-2 rounded-t-md border border-b-0 px-3.5 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus",
              selected
                ? "border-rule bg-surface text-ink shadow-[inset_0_2px_0_var(--primary)]"
                : "border-transparent text-ink-muted hover:bg-surface-muted/60 hover:text-ink",
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
