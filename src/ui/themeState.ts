export type Theme = "light" | "dark";

export interface ThemeOverride {
  /** Store snapshot the temporary override was anchored to. */
  base: Theme;
  /** Theme value applied by the in-tab toggle. */
  value: Theme;
  /** Store notification version the override belongs to. */
  version: number;
}

/**
 * Keeps a temporary in-tab toggle override only while the external store still
 * reports the original base snapshot and has not notified a newer change. Once
 * the store moves away from that base (for example after catching up to the
 * toggle, or after a storage/system change from another source), stale
 * override state can never be applied again even if the store later returns
 * to the original base value.
 */
export function reconcileThemeOverride(
  override: ThemeOverride | null,
  storeTheme: Theme,
  storeVersion: number,
): ThemeOverride | null {
  if (override === null) {
    return null;
  }
  if (override.version !== storeVersion) {
    return null;
  }
  return override.base === storeTheme ? override : null;
}

export function resolveTheme(
  override: ThemeOverride | null,
  storeTheme: Theme,
  storeVersion: number,
): Theme {
  return reconcileThemeOverride(override, storeTheme, storeVersion)?.value ?? storeTheme;
}
