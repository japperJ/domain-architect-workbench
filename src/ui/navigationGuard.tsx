"use client";

import {
  createContext,
  useContext,
  useMemo,
  useRef,
  type ReactNode,
} from "react";

type NavigationGuard = (proceed: () => void) => void;

interface NavigationGuardContextValue {
  /** Registers the active guard (for example unsaved Artifact edits), or clears it. */
  setGuard(guard: NavigationGuard | null): void;
  /**
   * Runs the guard for an in-app navigation. Returns true when a guard handled
   * the navigation (the caller must cancel the default link navigation).
   */
  guardNavigation(proceed: () => void): boolean;
}

const NavigationGuardContext = createContext<NavigationGuardContextValue | null>(null);

/**
 * Lets the Task Workspace intercept in-app links outside its own subtree (such
 * as the header wordmark) while the Artifact editor holds unsaved changes. The
 * browser's own beforeunload guard still covers reloads and external
 * navigation.
 */
export function NavigationGuardProvider({ children }: { children: ReactNode }) {
  const guardRef = useRef<NavigationGuard | null>(null);
  const value = useMemo<NavigationGuardContextValue>(
    () => ({
      setGuard(guard) {
        guardRef.current = guard;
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
