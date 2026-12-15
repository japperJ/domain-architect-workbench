"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";

type NavigationGuard = (proceed: () => void, description?: string) => void;

interface NavigationGuardContextValue {
  /** Registers the active guard (for example unsaved Artifact edits), or clears it. */
  setGuard(guard: NavigationGuard | null): void;
  /**
   * Runs the guard for an in-app navigation. Returns true when a guard handled
   * the navigation (the caller must cancel the default link navigation).
   */
  guardNavigation(proceed: () => void): boolean;
}

interface NavigationDestinationLike {
  key?: string;
  index?: number;
  sameDocument?: boolean;
  url?: string;
}

interface NavigateEventLike extends Event {
  navigationType?: string;
  destination?: NavigationDestinationLike;
  canIntercept?: boolean;
}

interface NavigationHistoryEntryLike {
  key?: string;
  index?: number;
}

interface NavigationLike extends EventTarget {
  currentEntry?: NavigationHistoryEntryLike | null;
  traverseTo?: (key: string) => void;
}

interface WindowWithNavigation extends Window {
  navigation?: NavigationLike;
}

interface ApprovedTraversal {
  key: string | null;
  index: number | null;
}

interface SavedHistoryEntry {
  href: string;
  state: unknown;
}

const NavigationGuardContext = createContext<NavigationGuardContextValue | null>(null);

/**
 * Lets the Task Workspace intercept in-app links outside its own subtree (such
 * as the header wordmark) and same-document browser Back/Forward traversal
 * while the Artifact editor holds unsaved changes. The browser's own
 * beforeunload guard still covers reloads and cross-document navigation.
 */
export function NavigationGuardProvider({ children }: { children: ReactNode }) {
  const guardRef = useRef<NavigationGuard | null>(null);
  const approvedTraversalRef = useRef<ApprovedTraversal | null>(null);
  const fallbackBaselineRef = useRef<SavedHistoryEntry | null>(null);
  const fallbackApprovedRef = useRef(false);

  useEffect(() => {
    const navigation = (window as WindowWithNavigation).navigation;

    if (navigation && typeof navigation.addEventListener === "function") {
      const activeNavigation = navigation;

      function handleNavigate(rawEvent: Event) {
        const event = rawEvent as NavigateEventLike;
        if (event.navigationType !== "traverse") {
          return;
        }
        if (event.destination?.sameDocument === false) {
          return;
        }
        const guard = guardRef.current;
        if (!guard) {
          return;
        }
        const destination = event.destination;
        if (!destination) {
          return;
        }

        const approved = approvedTraversalRef.current;
        if (approved !== null) {
          const matches =
            approved.key !== null
              ? destination.key === approved.key
              : approved.index !== null && destination.index === approved.index;
          approvedTraversalRef.current = null;
          if (matches) {
            // Let the confirmed history traversal proceed to Next.js routing.
            return;
          }
        }

        if (event.defaultPrevented) {
          return;
        }
        event.preventDefault();

        const currentIndex = activeNavigation.currentEntry?.index;
        const delta =
          typeof destination.index === "number" && typeof currentIndex === "number"
            ? destination.index - currentIndex
            : null;
        const description =
          delta !== null && delta < 0
            ? "going back"
            : delta !== null && delta > 0
              ? "going forward"
              : "using browser history";

        guard(() => {
          if (destination.key && typeof activeNavigation.traverseTo === "function") {
            approvedTraversalRef.current = {
              key: destination.key,
              index: destination.index ?? null,
            };
            activeNavigation.traverseTo(destination.key);
            return;
          }
          if (delta !== null && delta !== 0) {
            approvedTraversalRef.current = {
              key: destination.key ?? null,
              index: destination.index ?? null,
            };
            window.history.go(delta);
            return;
          }
          if (delta === 0) {
            approvedTraversalRef.current = null;
          }
        }, description);
      }

      activeNavigation.addEventListener("navigate", handleNavigate);
      return () => {
        activeNavigation.removeEventListener("navigate", handleNavigate);
        approvedTraversalRef.current = null;
      };
    }

    // Fallback for browsers without the Navigation API: popstate fires after
    // the browser has already moved, so restore the guarded entry, ask for
    // confirmation, and replay the saved destination only after a discard.
    function handlePopState(event: PopStateEvent) {
      const guard = guardRef.current;
      if (!guard) {
        return;
      }
      if (fallbackApprovedRef.current) {
        fallbackApprovedRef.current = false;
        return;
      }
      const baseline = fallbackBaselineRef.current;
      if (!baseline) {
        return;
      }
      event.stopImmediatePropagation();

      const destination: SavedHistoryEntry = {
        href: window.location.href,
        state: window.history.state,
      };
      // Cancel the provisional history transition and restore the workspace URL.
      window.history.pushState(baseline.state, "", baseline.href);

      guard(() => {
        fallbackApprovedRef.current = true;
        window.history.pushState(destination.state, "", destination.href);
        window.dispatchEvent(new PopStateEvent("popstate", { state: destination.state }));
      }, "using browser history");
    }

    window.addEventListener("popstate", handlePopState, true);
    return () => {
      window.removeEventListener("popstate", handlePopState, true);
      fallbackApprovedRef.current = false;
    };
  }, []);

  const value = useMemo<NavigationGuardContextValue>(
    () => ({
      setGuard(guard) {
        guardRef.current = guard;
        if (guard === null) {
          approvedTraversalRef.current = null;
          fallbackBaselineRef.current = null;
        } else if (typeof window !== "undefined") {
          fallbackBaselineRef.current = {
            href: window.location.href,
            state: window.history.state,
          };
        }
      },
      guardNavigation(proceed) {
        const guard = guardRef.current;
        if (!guard) {
          return false;
        }
        guard(proceed);
        return true;
      },
    }),
    [],
  );

  return (
    <NavigationGuardContext.Provider value={value}>{children}</NavigationGuardContext.Provider>
  );
}

export function useNavigationGuard(): NavigationGuardContextValue {
  const value = useContext(NavigationGuardContext);
  if (!value) {
    throw new Error("useNavigationGuard must be used within NavigationGuardProvider.");
  }
  return value;
}
