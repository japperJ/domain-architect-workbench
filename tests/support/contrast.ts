/**
 * Test-only WCAG contrast helpers. These parse the shared token blocks in
 * src/app/globals.css and compute contrast ratios from them so both themes are
 * checked against the real source of truth.
 */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function parseHexColor(value: string): Rgb {
  const hex = value.trim().replace(/^#/, "");
  const expanded =
    hex.length === 3
      ? hex
          .split("")
          .map((char) => char + char)
          .join("")
      : hex;
  if (!/^[0-9a-fA-F]{6}$/.test(expanded)) {
    throw new Error(`Unsupported colour value: ${value}`);
  }
  return {
    r: Number.parseInt(expanded.slice(0, 2), 16),
    g: Number.parseInt(expanded.slice(2, 4), 16),
    b: Number.parseInt(expanded.slice(4, 6), 16),
  };
}

export function relativeLuminance(rgb: Rgb): number {
  const channel = (value: number) => {
    const normalized = value / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : Math.pow((normalized + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

export function contrastRatio(foreground: string, background: string): number {
  const first = relativeLuminance(parseHexColor(foreground));
  const second = relativeLuminance(parseHexColor(background));
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Parses a browser computed `rgb(r, g, b)` or `rgba(...)` colour. */
export function parseCssRgb(value: string): Rgb {
  const match = value.match(/rgba?\(([^)]+)\)/);
  if (!match) {
    throw new Error(`Unsupported CSS colour: ${value}`);
  }
  const parts = match[1]!.split(/[,\s/]+/).filter(Boolean).map(Number);
  if (parts.length < 3 || parts.slice(0, 3).some((part) => Number.isNaN(part))) {
    throw new Error(`Unsupported CSS colour: ${value}`);
  }
  return { r: parts[0]!, g: parts[1]!, b: parts[2]! };
}

export function contrastRatioOfRgb(
  foreground: { r: number; g: number; b: number },
  background: { r: number; g: number; b: number },
): number {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Extracts custom properties from a single CSS rule block selector. */
export function parseCssVariables(css: string, selector: ":root" | ".dark"): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`));
  if (!match) {
    throw new Error(`Could not find ${selector} block in globals.css`);
  }
  const variables: Record<string, string> = {};
  for (const line of match[1]!.split(";")) {
    const separator = line.indexOf(":");
    if (separator === -1) {
      continue;
    }
    const name = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (name.startsWith("--")) {
      variables[name] = value;
    }
  }
  return variables;
}

export interface ThemePalette {
  light: Record<string, string>;
  dark: Record<string, string>;
}

/** Reads both theme palettes from globals.css; dark inherits unspecified root tokens. */
export function readThemePalette(css: string): ThemePalette {
  const root = parseCssVariables(css, ":root");
  const darkOverrides = parseCssVariables(css, ".dark");
  const colorTokens = (variables: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(variables).filter(([name]) => !name.startsWith("--font-")),
    );
  const light = colorTokens(root);
  const dark = { ...light, ...colorTokens(darkOverrides) };
  return { light, dark };
}
