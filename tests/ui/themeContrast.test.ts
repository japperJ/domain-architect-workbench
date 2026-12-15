import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  MERMAID_FONT_FAMILY,
  MERMAID_REQUIRED_CSS_VARIABLES,
  mermaidConfig,
  mermaidThemeVariables,
} from "@/ui/mermaidTheme";
import { contrastRatio, parseHexColor, readThemePalette } from "../support/contrast";

const css = readFileSync(resolve(process.cwd(), "src/app/globals.css"), "utf8");
const { light, dark } = readThemePalette(css);

const TEXT_PAIRS: ReadonlyArray<[string, string]> = [
  ["--ink", "--paper"],
  ["--ink", "--surface"],
  ["--ink", "--surface-muted"],
  ["--ink", "--primary-soft"],
  ["--ink", "--caution-surface"],
  ["--ink", "--danger-surface"],
  ["--ink", "--success-surface"],
  ["--ink-muted", "--paper"],
  ["--ink-muted", "--surface"],
  ["--ink-muted", "--surface-muted"],
  ["--ink-muted", "--primary-soft"],
  ["--primary", "--paper"],
  ["--primary", "--surface"],
  ["--primary", "--surface-muted"],
  ["--primary", "--primary-soft"],
  ["--primary-ink", "--primary"],
  ["--primary-ink", "--primary-hover"],
  ["--caution", "--paper"],
  ["--caution", "--surface"],
  ["--caution", "--surface-muted"],
  ["--caution", "--caution-surface"],
  ["--danger", "--paper"],
  ["--danger", "--surface"],
  ["--danger", "--danger-surface"],
  ["--success", "--paper"],
  ["--success", "--surface"],
  ["--success", "--success-surface"],
];

const NON_TEXT_PAIRS: ReadonlyArray<[string, string]> = [
  ["--rule-strong", "--surface"],
  ["--rule-strong", "--paper"],
  ["--rule-strong", "--surface-muted"],
  ["--focus", "--paper"],
  ["--focus", "--surface"],
  ["--focus", "--surface-muted"],
  ["--focus", "--primary-soft"],
  ["--caution-rule", "--surface"],
  ["--caution-rule", "--paper"],
  ["--caution-rule", "--caution-surface"],
  ["--primary", "--surface"],
  ["--success", "--surface"],
];

function resolveToken(palette: Record<string, string>, name: string): string {
  const value = palette[name];
  if (!value) {
    throw new Error(`Missing token ${name}`);
  }
  return value;
}

describe("drafting-desk theme tokens", () => {
  for (const [themeName, palette] of [
    ["light", light],
    ["dark", dark],
  ] as const) {
    describe(`${themeName} theme`, () => {
      it.each(TEXT_PAIRS)(
        "%s text on %s meets WCAG AA 4.5:1",
        (foreground, background) => {
          const ratio = contrastRatio(
            resolveToken(palette, foreground),
            resolveToken(palette, background),
          );
          expect(
            ratio,
            `${themeName}: ${foreground} (${palette[foreground]}) on ${background} (${palette[background]}) = ${ratio.toFixed(2)}:1`,
          ).toBeGreaterThanOrEqual(4.5);
        },
      );

      it.each(NON_TEXT_PAIRS)(
        "%s interface boundary on %s meets WCAG 3:1",
        (foreground, background) => {
          const ratio = contrastRatio(
            resolveToken(palette, foreground),
            resolveToken(palette, background),
          );
          expect(
            ratio,
            `${themeName}: ${foreground} (${palette[foreground]}) on ${background} (${palette[background]}) = ${ratio.toFixed(2)}:1`,
          ).toBeGreaterThanOrEqual(3);
        },
      );

      it("defines every token Mermaid diagrams need", () => {
        for (const variable of MERMAID_REQUIRED_CSS_VARIABLES) {
          const value = palette[variable];
          expect(value, `${themeName} is missing ${variable}`).toBeTruthy();
          expect(() => parseHexColor(value!), `${themeName} ${variable}=${value}`).not.toThrow();
        }
      });
    });
  }

  it("defines the same theme-aware colour token names in light and dark blocks", () => {
    const darkBlock = css.match(/\.dark\s*\{([\s\S]*?)\}/)?.[1] ?? "";
    const tokenNames = (block: string) =>
      Array.from(block.matchAll(/(--[a-z-]+)\s*:/g))
        .map((match) => match[1]!)
        .filter((name) => !name.startsWith("--font-"));
    const rootBlock = css.match(/:root\s*\{([\s\S]*?)\}/)?.[1] ?? "";
    expect(tokenNames(darkBlock).sort()).toEqual(tokenNames(rootBlock).sort());
  });
});

describe("Mermaid theme mapping", () => {
  it("maps Mermaid variables from the shared CSS token names", () => {
    const tokens: Record<string, string> = {
      "--surface": "#111111",
      "--primary-soft": "#222222",
      "--ink": "#eeeeee",
      "--primary": "#3366ff",
      "--ink-muted": "#bbbbbb",
      "--paper": "#0a0a0a",
      "--surface-muted": "#333333",
      "--rule-strong": "#777777",
      "--caution-surface": "#442200",
      "--caution": "#ffbb55",
      "--caution-rule": "#996633",
      "--danger-surface": "#441111",
      "--danger": "#ff9999",
    };
    const variables = mermaidThemeVariables((name) => tokens[name] ?? "");
    expect(variables.background).toBe("#111111");
    expect(variables.primaryColor).toBe("#222222");
    expect(variables.primaryTextColor).toBe("#eeeeee");
    expect(variables.primaryBorderColor).toBe("#3366ff");
    expect(variables.lineColor).toBe("#bbbbbb");
    expect(variables.mainBkg).toBe("#222222");
    expect(variables.clusterBkg).toBe("#333333");
    expect(variables.edgeLabelBackground).toBe("#111111");
    expect(variables.noteTextColor).toBe("#ffbb55");
    expect(variables.errorTextColor).toBe("#ff9999");
    expect(Object.values(variables).every((value) => value.trim().length > 0)).toBe(true);
  });

  it("builds a base-theme Mermaid config that preserves natural diagram size", () => {
    const config = mermaidConfig({ background: "#111111", textColor: "#eeeeee" });
    expect(config.theme).toBe("base");
    expect(config.securityLevel).toBe("strict");
    expect(config.startOnLoad).toBe(false);
    expect(config.suppressErrorRendering).toBe(true);
    expect(config.fontFamily).toBe(MERMAID_FONT_FAMILY);
    expect(config.themeVariables.background).toBe("#111111");
    expect(config.themeVariables.fontFamily).toBe(MERMAID_FONT_FAMILY);
    expect(config.flowchart.useMaxWidth).toBe(false);
    expect(config.sequence.useMaxWidth).toBe(false);
  });
});
