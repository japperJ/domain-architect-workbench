import { describe, expect, it } from "vitest";

import {
  reconcileThemeOverride,
  resolveTheme,
  type ThemeOverride,
} from "@/ui/themeState";

describe("theme override reconciliation", () => {
  it("keeps an override while the store still reports its base snapshot", () => {
    const override: ThemeOverride = { base: "light", value: "dark", version: 1 };
    expect(reconcileThemeOverride(override, "light", 1)).toBe(override);
    expect(resolveTheme(override, "light", 1)).toBe("dark");
  });

  it("ignores the override once the store catches up to its value", () => {
    const override: ThemeOverride = { base: "light", value: "dark", version: 1 };
    expect(reconcileThemeOverride(override, "dark", 1)).toBeNull();
    expect(resolveTheme(override, "dark", 1)).toBe("dark");
  });

  it("never resurrects a stale override after a later store notification returns to the base", () => {
    const toggleOverride: ThemeOverride = { base: "light", value: "dark", version: 1 };
    // Store catches up to dark, then a later cross-tab storage event notifies
    // version 2 and sets the store back to light.
    expect(resolveTheme(toggleOverride, "dark", 1)).toBe("dark");
    expect(reconcileThemeOverride(toggleOverride, "light", 2)).toBeNull();
    expect(resolveTheme(toggleOverride, "light", 2)).toBe("light");
    // Even if an even later notification moved the store to dark, the old
    // override still belongs to version 1 and stays discarded.
    expect(resolveTheme(toggleOverride, "dark", 3)).toBe("dark");
    expect(reconcileThemeOverride(toggleOverride, "dark", 3)).toBeNull();
  });

  it("returns the store theme when no override is present", () => {
    expect(reconcileThemeOverride(null, "light", 1)).toBeNull();
    expect(reconcileThemeOverride(null, "dark", 1)).toBeNull();
    expect(resolveTheme(null, "light", 1)).toBe("light");
    expect(resolveTheme(null, "dark", 1)).toBe("dark");
  });
});
