import { MAX_TOTAL_SCORE, factorRatings, scoringFactor, anchorForRating } from "../../scoring";
import { tierLabel } from "../../tier";
import type { FactorKey } from "../../scoring";
import type { ArtifactContext } from "../types";

/** Returns an explicit prompt beginning with "To confirm:". */
export function toConfirm(prompt: string): string {
  const trimmed = prompt.trim();
  return /^to confirm:/i.test(trimmed) ? trimmed : `To confirm: ${trimmed}`;
}

export function optionalText(value: string | null, prompt: string): string {
  return value !== null && value.trim().length > 0 ? value.trim() : toConfirm(prompt);
}

export function bullets(items: readonly string[]): string {
  return items.map((item) => `- ${item}`).join("\n");
}

export function promptBullets(prompts: readonly string[]): string {
  return bullets(prompts.map((prompt) => toConfirm(prompt)));
}

/** GFM task list items. */
export function checklist(items: readonly string[]): string {
  return items.map((item) => `- [ ] ${item}`).join("\n");
}

/** Wraps Mermaid source in a fenced code block. */
export function mermaid(source: string): string {
  return ["```mermaid", source.trim(), "```"].join("\n");
}

/**
 * Escapes user-supplied text that is interpolated inline into template prose,
 * list items, or table cells. Structural Markdown punctuation is backslash
 * escaped so user text can never create headings (ATX or Setext), code fences,
 * thematic breaks, HTML, Mermaid blocks, or inline code/emphasis/link syntax,
 * while ordinary prose characters and line breaks remain readable. Intake
 * fields are sanitized once at render time in `sanitizeArtifactContext`.
 */
export function escapeInlineUserText(value: string): string {
  const normalized = value.replace(/\r\n?/g, "\n");
  return normalized
    .split("\n")
    .map((line) => {
      const escaped = line.replace(/[\\`*_[\]<>#~|]/g, "\\$&");
      // Neutralize block-start constructs: Setext/thematic break lines, bullet
      // lists, and ordered list markers. Leading whitespace is preserved.
      return escaped
        .replace(/^(\s*)([-+=])/, "$1\\$2")
        .replace(/^(\s*\d+)([.)])(?=\s)/, "$1\\$2");
    })
    .join("\n");
}

/**
 * Wraps free-form block text (the Raw Request) in a fenced code block whose
 * fence is longer than every backtick run in the content, so user text cannot
 * close the fence or introduce rendered headings, Mermaid blocks, or HTML.
 */
export function fenceUserBlock(value: string): string {
  const normalized = value.replace(/\r\n?/g, "\n");
  let maxRun = 0;
  for (const match of normalized.matchAll(/`+/g)) {
    maxRun = Math.max(maxRun, match[0].length);
  }
  const fence = "`".repeat(Math.max(3, maxRun + 1));
  return [`${fence}text`, normalized, fence].join("\n");
}

/** Returns a context whose user-supplied Intake values are Markdown-safe. */
export function sanitizeArtifactContext(ctx: ArtifactContext): ArtifactContext {
  return {
    ...ctx,
    title: escapeInlineUserText(ctx.title),
    rawRequest: fenceUserBlock(ctx.rawRequest),
    desiredOutcome:
      ctx.desiredOutcome === null ? null : escapeInlineUserText(ctx.desiredOutcome),
    requester: ctx.requester === null ? null : escapeInlineUserText(ctx.requester),
    affectedSystems: ctx.affectedSystems.map(escapeInlineUserText),
    constraints: ctx.constraints === null ? null : escapeInlineUserText(ctx.constraints),
    tierOverride: ctx.tierOverride
      ? { ...ctx.tierOverride, justification: escapeInlineUserText(ctx.tierOverride.justification) }
      : null,
  };
}

export function escapeTableCell(value: string): string {
  // User text is inline-escaped before it reaches table cells, so only collapse
  // line breaks (which would break the GFM row) and ensure unescaped pipes are
  // delimited without double-escaping already-escaped ones.
  return value
    .replace(/(?<!\\)\|/g, "\\|")
    .replace(/\r?\n/g, " ")
    .trim();
}

export function gfmTable(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const headerLine = `| ${headers.map(escapeTableCell).join(" | ")} |`;
  const separatorLine = `| ${headers.map(() => "---").join(" | ")} |`;
  const rowLines = rows.map((row) => `| ${row.map(escapeTableCell).join(" | ")} |`);
  return [headerLine, separatorLine, ...rowLines].join("\n");
}

export function factorStatement(ctx: ArtifactContext, key: FactorKey): string {
  const factor = scoringFactor(key);
  const rating = ctx.factorScores[key];
  return `${factor.label}: ${rating} / 3 — ${anchorForRating(key, rating)}`;
}

export function affectedSystemsList(ctx: ArtifactContext): string {
  if (ctx.affectedSystems.length === 0) {
    return toConfirm("Which systems and teams are affected by this Task?");
  }
  return bullets(ctx.affectedSystems);
}

export function scoringTable(ctx: ArtifactContext): string {
  return gfmTable(
    ["Scoring Factor", "Rating", "Anchor"],
    factorRatings(ctx.factorScores).map((rating) => [
      rating.label,
      `${rating.rating} / 3`,
      rating.anchor,
    ]),
  );
}

export function totalLine(ctx: ArtifactContext): string {
  return `${ctx.totalScore} / ${MAX_TOTAL_SCORE}`;
}

export function effectiveTierLine(ctx: ArtifactContext): string {
  return `Effective Tier: ${tierLabel(ctx.effectiveTier)}`;
}

export function overrideSummaryLines(ctx: ArtifactContext): string[] {
  if (!ctx.tierOverride) {
    return ["No Tier Override."];
  }
  return [
    `- Tier Override: ${tierLabel(ctx.tierOverride.tier)}`,
    `- Justification: ${ctx.tierOverride.justification}`,
    `- ${effectiveTierLine(ctx)}`,
  ];
}
