"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";

import { cn } from "./cn";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) {
    return [];
  }
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) =>
      !element.hasAttribute("hidden") &&
      element.getAttribute("aria-hidden") !== "true" &&
      element.offsetParent !== null,
  );
}

/**
 * Modal dialog primitive. While open it moves focus inside, traps Tab and
 * Shift+Tab within the panel, pulls stray focus back, locks page scroll, and
 * closes on Escape or a backdrop click only when `dismissible` is true. When it
 * closes it returns focus to the element that was focused before it opened.
 *
 * Backdrop dismissal requires both the press and the click to start and finish
 * on the backdrop itself, so selecting text inside the panel and releasing
 * outside never dismisses the dialog by accident. Dialogs that submit work pass
 * `dismissible={false}` and `busy` while a request is in flight so backdrop
 * clicks and Escape cannot close them mid-save.
 */
export function Dialog({
  open,
  onClose,
  titleId,
  describedById,
  className,
  initialFocusRef,
  dismissible = true,
  busy = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  titleId: string;
  describedById?: string;
  className?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
  dismissible?: boolean;
  busy?: boolean;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);
  const backdropPressRef = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
    dismissibleRef.current = dismissible;
  }, [onClose, dismissible]);

  useEffect(() => {
    if (!open) {
      return;
    }
    previouslyFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const panel = panelRef.current;
    const focusTarget =
      initialFocusRef?.current ?? focusableElements(panel)[0] ?? panel;
    focusTarget?.focus();

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function requestDismiss() {
      if (!dismissibleRef.current) {
        return;
      }
      onCloseRef.current();
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        // Always prevent the page behind the dialog from reacting, even while
        // a submission temporarily blocks dismissal.
        event.preventDefault();
        event.stopPropagation();
        requestDismiss();
        return;
      }
      if (event.key !== "Tab") {
        return;
      }
      const items = focusableElements(panelRef.current);
      const active = document.activeElement;
      if (items.length === 0) {
        event.preventDefault();
        panelRef.current?.focus();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const inside = active instanceof Node && panelRef.current?.contains(active);
      if (!inside) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    function handleFocusIn(event: FocusEvent) {
      const panel = panelRef.current;
      if (!panel || !(event.target instanceof Node) || panel.contains(event.target)) {
        return;
      }
      const target = focusableElements(panel)[0] ?? panel;
      target.focus();
    }

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("focusin", handleFocusIn);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("focusin", handleFocusIn);
      document.body.style.overflow = previousOverflow;
      const previous = previouslyFocusedRef.current;
      if (previous && previous.isConnected) {
        previous.focus();
      }
    };
    // `initialFocusRef` is a ref object; re-running only when the dialog opens
    // keeps focus restoration scoped to one open/close cycle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 p-0 sm:items-center sm:p-6"
      data-dialog-backdrop
      onPointerDown={(event) => {
        backdropPressRef.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        const startedOnBackdrop = backdropPressRef.current;
        backdropPressRef.current = false;
        if (startedOnBackdrop && event.target === event.currentTarget) {
          if (dismissibleRef.current) {
            onCloseRef.current();
          }
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={describedById}
        aria-busy={busy || undefined}
        tabIndex={-1}
        className={cn(
          "flex max-h-[85vh] w-full flex-col overflow-hidden rounded-t-xl border border-rule bg-surface shadow-2xl outline-none sm:max-h-[85dvh] sm:rounded-xl",
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}
