/**
 * Maps the drafting-desk CSS design tokens onto Mermaid theme variables.
 * Mermaid renders to SVG and needs concrete colour values, so the component
 * reads the live token values from the document instead of duplicating hex
 * colours here. Keeping the mapping pure makes it testable and lets the
 * diagram follow every theme change with the same tokens as the rest of the UI.
 */

export type TokenReader = (cssVariable: string) => string;

export const MERMAID_TOKEN_MAP = {
  background: "--surface",
  primaryColor: "--primary-soft",
  primaryTextColor: "--ink",
  primaryBorderColor: "--primary",
  lineColor: "--ink-muted",
  secondaryColor: "--paper",
  tertiaryColor: "--surface",
  textColor: "--ink",
  mainBkg: "--primary-soft",
  nodeBorder: "--primary",
  nodeTextColor: "--ink",
  clusterBkg: "--surface-muted",
  clusterBorder: "--rule-strong",
  titleColor: "--ink",
  edgeLabelBackground: "--surface",
  arrowheadColor: "--ink-muted",
  defaultLinkColor: "--ink-muted",
  secondaryTextColor: "--ink",
  tertiaryTextColor: "--ink",
  actorBkg: "--primary-soft",
  actorBorder: "--primary",
  actorTextColor: "--ink",
  actorLineColor: "--ink-muted",
  labelBoxBkgColor: "--primary-soft",
  labelBoxBorderColor: "--primary",
  labelTextColor: "--ink",
  loopTextColor: "--ink",
  signalColor: "--ink-muted",
  signalTextColor: "--ink",
  noteBkgColor: "--caution-surface",
  noteTextColor: "--caution",
  noteBorderColor: "--caution-rule",
  errorBkgColor: "--danger-surface",
  errorTextColor: "--danger",
  activationBkgColor: "--primary-soft",
  activationBorderColor: "--primary",
} as const satisfies Record<string, string>;

export type MermaidTokenVariable = keyof typeof MERMAID_TOKEN_MAP;

/** CSS custom properties that must exist in both theme blocks for diagrams. */
export const MERMAID_REQUIRED_CSS_VARIABLES: readonly string[] = Array.from(
  new Set(Object.values(MERMAID_TOKEN_MAP)),
);

export const MERMAID_FONT_FAMILY =
  '"Inter Variable", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';

/** Builds Mermaid themeVariables from any CSS custom property reader. */
export function mermaidThemeVariables(readToken: TokenReader): Record<string, string> {
  const variables: Record<string, string> = {};
  for (const [mermaidKey, cssVariable] of Object.entries(MERMAID_TOKEN_MAP)) {
    variables[mermaidKey] = readToken(cssVariable).trim();
  }
  return variables;
}

/** Reads live design tokens from the document root for Mermaid rendering. */
export function readDocumentTokenReader(): TokenReader {
  const styles = getComputedStyle(document.documentElement);
  return (cssVariable: string) => styles.getPropertyValue(cssVariable);
}

/** Mermaid initialisation config shared across themes. */
export function mermaidConfig(themeVariables: Record<string, string>) {
  const variables: Record<string, string> = {
    ...themeVariables,
    fontFamily: MERMAID_FONT_FAMILY,
    fontSize: "15px",
    useGradient: "false",
    dropShadow: "none",
  };
  return {
    startOnLoad: false,
    securityLevel: "strict" as const,
    suppressErrorRendering: true,
    theme: "base" as const,
    fontFamily: MERMAID_FONT_FAMILY,
    themeVariables: variables,
    flowchart: {
      useMaxWidth: false,
      htmlLabels: true,
      curve: "basis" as const,
      padding: 12,
      nodeSpacing: 32,
      rankSpacing: 48,
      wrappingWidth: 220,
    },
    sequence: { useMaxWidth: false },
    class: { useMaxWidth: false },
    state: { useMaxWidth: false },
    er: { useMaxWidth: false },
    gantt: { useMaxWidth: false },
    journey: { useMaxWidth: false },
    pie: { useMaxWidth: false },
    gitGraph: { useMaxWidth: false },
  };
}
