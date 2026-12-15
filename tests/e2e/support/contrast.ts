import type { Page } from "@playwright/test";

export interface ContrastIssue {
  label: string;
  text: string;
  ratio: number;
  required: number;
  foreground: string;
  background: string;
}

export interface ControlContrastIssue {
  label: string;
  kind: "border" | "placeholder";
  ratio: number;
  required: number;
  foreground: string;
  background: string;
}

/**
 * Injected into the page so every contrast check uses the browser's own
 * computed styles (resolved tokens, color-mix, opacity, inherited colours)
 * instead of re-deriving CSS in the test process. Test-only: never bundled into
 * the app.
 */
const BROWSER_HELPERS_SOURCE = `
  (() => {
    function parseColor(value) {
      if (!value) return null;
      const match = value.match(/rgba?\\(([^)]+)\\)/);
      if (!match) return null;
      const parts = match[1].split(/[,\\s/]+/).filter(Boolean).map(Number);
      if (parts.length < 3 || parts.slice(0, 3).some((part) => Number.isNaN(part))) return null;
      const alpha = parts.length > 3 && !Number.isNaN(parts[3]) ? parts[3] : 1;
      return [parts[0], parts[1], parts[2], alpha];
    }
    function toCss(color) {
      return "rgba(" + color[0].toFixed(0) + ", " + color[1].toFixed(0) + ", " + color[2].toFixed(0) + ", " + color[3].toFixed(2) + ")";
    }
    function composite(foreground, background) {
      const alpha = foreground[3];
      return [
        foreground[0] * alpha + background[0] * (1 - alpha),
        foreground[1] * alpha + background[1] * (1 - alpha),
        foreground[2] * alpha + background[2] * (1 - alpha),
        1,
      ];
    }
    function channel(value) {
      const normalized = value / 255;
      return normalized <= 0.03928 ? normalized / 12.92 : Math.pow((normalized + 0.055) / 1.055, 2.4);
    }
    function luminance(color) {
      return 0.2126 * channel(color[0]) + 0.7152 * channel(color[1]) + 0.0722 * channel(color[2]);
    }
    function ratio(first, second) {
      const a = luminance(first);
      const b = luminance(second);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    }
    function effectiveBackground(element) {
      const layers = [];
      let node = element;
      while (node && node.nodeType === 1) {
        const parsed = parseColor(getComputedStyle(node).backgroundColor);
        if (parsed && parsed[3] > 0) layers.push(parsed);
        node = node.parentElement;
      }
      let result = [255, 255, 255, 1];
      for (let index = layers.length - 1; index >= 0; index -= 1) {
        result = composite(layers[index], result);
      }
      return result;
    }
    function labelFor(element) {
      const id = element.id ? "#" + element.id : "";
      const cls = typeof element.className === "string" && element.className ? "." + element.className.trim().split(/\\s+/).slice(0, 2).join(".") : "";
      return element.tagName.toLowerCase() + id + cls;
    }
    function isVisible(element) {
      if (!(element instanceof Element)) return false;
      if (element.closest('[aria-hidden="true"], .sr-only, script, style, noscript, template, [hidden]')) return false;
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return false;
      if (rect.width <= 2 && rect.height <= 2) return false;
      let node = element;
      while (node) {
        if (node instanceof HTMLElement && (node.disabled || node.getAttribute("aria-disabled") === "true")) return false;
        node = node.parentElement;
      }
      return true;
    }
    window.__dawContrast = { parseColor, toCss, composite, effectiveBackground, ratio, labelFor, isVisible };
  })();
`;

interface BrowserContrastHelpers {
  parseColor(value: string): [number, number, number, number] | null;
  toCss(color: [number, number, number, number]): string;
  composite(
    foreground: [number, number, number, number],
    background: [number, number, number, number],
  ): [number, number, number, number];
  effectiveBackground(element: Element): [number, number, number, number];
  ratio(first: [number, number, number, number], second: [number, number, number, number]): number;
  labelFor(element: Element): string;
  isVisible(element: Element): boolean;
}

declare global {
  interface Window {
    __dawContrast: BrowserContrastHelpers;
  }
}

/** Must be called before the first navigation on a page. */
export async function installContrastHelpers(page: Page): Promise<void> {
  await page.addInitScript({ content: BROWSER_HELPERS_SOURCE });
}

/** Finds visible text whose computed colour fails WCAG AA against its composited background. */
export async function findTextContrastIssues(
  page: Page,
  rootSelector = "body",
): Promise<ContrastIssue[]> {
  return page.evaluate((selector) => {
    const helpers = window.__dawContrast;
    const root = document.querySelector(selector);
    if (!root) {
      throw new Error(`Contrast scan root not found: ${selector}`);
    }
    const issues: ContrastIssue[] = [];
    for (const element of Array.from(root.querySelectorAll("*"))) {
      // SVG text uses `fill`, not `color`; Mermaid diagrams are checked separately.
      if (element.closest("svg")) {
        continue;
      }
      if (!(element instanceof HTMLElement)) {
        continue;
      }
      const directText = Array.from(element.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? "")
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (directText.length === 0 || !helpers.isVisible(element)) {
        continue;
      }
      const style = getComputedStyle(element);
      const foreground = helpers.parseColor(style.color);
      if (!foreground) {
        continue;
      }
      const background = helpers.effectiveBackground(element);
      const composedForeground = helpers.composite(foreground, background);
      const value = helpers.ratio(composedForeground, background);
      const fontSize = Number.parseFloat(style.fontSize);
      const weight = Number.parseInt(style.fontWeight, 10) || 400;
      const large = fontSize >= 24 || (fontSize >= 18.66 && weight >= 700);
      const required = large ? 3 : 4.5;
      if (value + 0.01 < required) {
        issues.push({
          label: helpers.labelFor(element),
          text: directText.slice(0, 48),
          ratio: Number(value.toFixed(2)),
          required,
          foreground: helpers.toCss(composedForeground),
          background: helpers.toCss(background),
        });
      }
    }
    return issues;
  }, rootSelector);
}

/** Checks form control borders and placeholder text against WCAG minimums. */
export async function findControlContrastIssues(
  page: Page,
  rootSelector = "body",
): Promise<ControlContrastIssue[]> {
  return page.evaluate((selector) => {
    const helpers = window.__dawContrast;
    const root = document.querySelector(selector);
    if (!root) {
      throw new Error(`Contrast scan root not found: ${selector}`);
    }
    const issues: ControlContrastIssue[] = [];
    const controls = root.querySelectorAll(
      'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="file"]), select, textarea',
    );
    for (const control of Array.from(controls)) {
      if (!helpers.isVisible(control)) {
        continue;
      }
      const style = getComputedStyle(control);
      const outside = helpers.effectiveBackground(control.parentElement ?? control);
      const border = helpers.parseColor(style.borderTopColor);
      const borderWidth = Number.parseFloat(style.borderTopWidth);
      if (border && border[3] > 0 && borderWidth > 0) {
        const borderValue = helpers.ratio(helpers.composite(border, outside), outside);
        if (borderValue + 0.01 < 3) {
          issues.push({
            label: helpers.labelFor(control),
            kind: "border",
            ratio: Number(borderValue.toFixed(2)),
            required: 3,
            foreground: helpers.toCss(border),
            background: helpers.toCss(outside),
          });
        }
      }
      const placeholder = control.getAttribute("placeholder");
      if (placeholder && placeholder.trim().length > 0) {
        const placeholderColor = helpers.parseColor(
          getComputedStyle(control, "::placeholder").color,
        );
        if (placeholderColor) {
          const inside = helpers.effectiveBackground(control);
          const value = helpers.ratio(helpers.composite(placeholderColor, inside), inside);
          if (value + 0.01 < 4.5) {
            issues.push({
              label: `${helpers.labelFor(control)}::placeholder`,
              kind: "placeholder",
              ratio: Number(value.toFixed(2)),
              required: 4.5,
              foreground: helpers.toCss(placeholderColor),
              background: helpers.toCss(inside),
            });
          }
        }
      }
    }
    const secondaryButtons = root.querySelectorAll(
      'button:not(:disabled)[class*="border-rule-strong"], a[class*="border-rule-strong"]',
    );
    for (const button of Array.from(secondaryButtons)) {
      if (!helpers.isVisible(button)) {
        continue;
      }
      const style = getComputedStyle(button);
      const outside = helpers.effectiveBackground(button.parentElement ?? button);
      const border = helpers.parseColor(style.borderTopColor);
      if (border) {
        const value = helpers.ratio(helpers.composite(border, outside), outside);
        if (value + 0.01 < 3) {
          issues.push({
            label: helpers.labelFor(button),
            kind: "border",
            ratio: Number(value.toFixed(2)),
            required: 3,
            foreground: helpers.toCss(border),
            background: helpers.toCss(outside),
          });
        }
      }
    }
    return issues;
  }, rootSelector);
}

export async function scanPageContrast(
  page: Page,
  rootSelector = "body",
): Promise<{ text: ContrastIssue[]; controls: ControlContrastIssue[] }> {
  const text = await findTextContrastIssues(page, rootSelector);
  const controls = await findControlContrastIssues(page, rootSelector);
  return { text, controls };
}

export async function contrastIssuesFor(
  page: Page,
  rootSelector = "body",
): Promise<string[]> {
  const { text, controls } = await scanPageContrast(page, rootSelector);
  return [
    ...text.map(
      (issue) =>
        `text "${issue.text}" (${issue.label}) ${issue.ratio}:1 < ${issue.required}:1 (${issue.foreground} on ${issue.background})`,
    ),
    ...controls.map(
      (issue) =>
        `${issue.kind} ${issue.label} ${issue.ratio}:1 < ${issue.required}:1 (${issue.foreground} on ${issue.background})`,
    ),
  ];
}
