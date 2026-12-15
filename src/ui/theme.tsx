"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { THEME_STORAGE_KEY } from "./theme-script";
import { resolveTheme, type Theme, type ThemeOverride } from "./themeState";

export type { Theme } from "./themeState";

interface ThemeContextValue {
  theme: Theme;
  setTheme(theme: Theme): void;
  toggleTheme(): void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);
const listeners = new Set<() => void>();
let storeVersion = 0;
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

function notifyThemeChange(): number {
  storeVersion += 1;
  for (const listener of Array.from(listeners)) {
    listener();
  }
  return storeVersion;
}

function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
}

function storedTheme(): Theme | null {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

function getSnapshot(): Theme {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

function getServerSnapshot(): Theme {
  return "light";
}

function systemTheme(): Theme {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function preferredTheme(): Theme {
  return storedTheme() ?? systemTheme();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

  const handleSystemChange = (event: MediaQueryListEvent) => {
    if (storedTheme() === null) {
      applyTheme(event.matches ? "dark" : "light");
      notifyThemeChange();
    }
  };

  const handleStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) {
      applyTheme(preferredTheme());
      notifyThemeChange();
    }
  };

  mediaQuery.addEventListener("change", handleSystemChange);
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    mediaQuery.removeEventListener("change", handleSystemChange);
    window.removeEventListener("storage", handleStorage);
  };
}

function subscribeNothing(): () => void {
  return () => undefined;
}

export function ThemeProvider({
  children,
  lockedTheme,
}: {
  children: ReactNode;
  /** Pins the provider to one theme and ignores stored, system, and cross-tab changes. */
  lockedTheme?: Theme;
}) {
  const storeTheme = useSyncExternalStore(
    lockedTheme ? subscribeNothing : subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  // A toggle click can land after hydration paints but before the store's
  // passive subscription is registered. The override keeps the control and UI
  // in sync immediately; it is ignored as soon as the store reports the change
  // (or any external system/storage update).
  const [override, setOverride] = useState<ThemeOverride | null>(null);
  const theme = lockedTheme ?? resolveTheme(override, storeTheme, storeVersion);
  const [, forceThemeSync] = useReducer((value: number) => value + 1, 0);

  // Locking a route (the Task Report) must pin the DOM palette too, not just
  // React context, so client-side transitions and Mermaid token reads stay
  // light. Unlocking restores the stored or system theme for the next route.
  useIsomorphicLayoutEffect(() => {
    if (!lockedTheme) {
      return;
    }
    applyTheme(lockedTheme);
    return () => {
      applyTheme(preferredTheme());
      notifyThemeChange();
      forceThemeSync();
    };
  }, [lockedTheme]);

  const setTheme = useCallback(
    (next: Theme) => {
      if (lockedTheme) {
        return;
      }
      applyTheme(next);
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // The chosen theme still applies for this page view when storage is unavailable.
      }
      const version = notifyThemeChange();
      setOverride({ base: storeTheme, value: next, version });
    },
    [lockedTheme, storeTheme],
  );

  const toggleTheme = useCallback(() => {
    setTheme(theme === "dark" ? "light" : "dark");
  }, [setTheme, theme]);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, setTheme, toggleTheme }),
    [theme, setTheme, toggleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) {
    throw new Error("useTheme must be used within ThemeProvider.");
  }
  return value;
}
