"use client";

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import type { SeedExampleSummary } from "@/domain/examples";
import { tierLabel } from "@/domain/tier";
import { Button } from "./Button";

export function LoadExampleMenu({
  examples,
  loadingKey,
  onLoad,
  disabled = false,
}: {
  examples: SeedExampleSummary[];
  loadingKey: string | null;
  onLoad(key: string): void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const menuId = useId();
  const isLoading = loadingKey !== null;
  const wasLoadingRef = useRef(false);

  // If loading a Seed Example fails, loadingKey returns to null while this
  // component stays mounted; restore focus to the trigger instead of leaving
  // keyboard users on the document body.
  useEffect(() => {
    if (wasLoadingRef.current && !isLoading && !disabled && !open) {
      triggerRef.current?.focus();
    }
    wasLoadingRef.current = isLoading;
  }, [isLoading, disabled, open]);

  const close = useCallback((returnFocus = false) => {
    setOpen(false);
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    itemRefs.current.find((item) => item && !item.disabled)?.focus();

    function handlePointerDown(event: PointerEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open]);

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = itemRefs.current.filter(
      (item): item is HTMLButtonElement => item !== null && !item.disabled,
    );
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      items[(currentIndex + 1) % items.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <Button
        ref={triggerRef}
        variant="secondary"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled || isLoading || examples.length === 0}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {isLoading ? (
          <>
            <span
              aria-hidden="true"
              className="draft-spinner h-3.5 w-3.5 rounded-full border-2 border-primary-ink/40 border-t-primary-ink"
            />
            Loading example…
          </>
        ) : (
          <>
            Load example
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              className="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m5 7.5 5 5 5-5" />
            </svg>
          </>
        )}
      </Button>

      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label="Load example"
          onKeyDown={handleMenuKeyDown}
          className="absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-rule bg-surface p-1.5 shadow-xl max-sm:fixed max-sm:inset-x-4 max-sm:top-20 max-sm:mt-0 max-sm:max-h-[calc(100dvh-6rem)] max-sm:w-auto max-sm:max-w-none max-sm:overflow-y-auto"
        >
          <p className="px-3 pb-1.5 pt-2 font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">
            Seed Examples
          </p>
          {examples.map((example, index) => (
            <button
              key={example.key}
              ref={(node) => {
                itemRefs.current[index] = node;
              }}
              type="button"
              role="menuitem"
              disabled={isLoading}
              onClick={() => {
                // Return focus to the trigger while loading so a failed load
                // leaves keyboard users on the control they just used.
                close(true);
                onLoad(example.key);
              }}
              className="flex w-full flex-col gap-1.5 rounded-md px-3 py-2.5 text-left transition-colors hover:bg-surface-muted focus-visible:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus disabled:opacity-60"
            >
              <span className="font-serif text-[15px] font-medium leading-snug text-ink">
                {example.title}
              </span>
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-ink-muted">
                <span className="text-ink">{tierLabel(example.tier)}</span>
                <span aria-hidden="true">·</span>
                <span>Total {example.totalScore} / 21</span>
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
