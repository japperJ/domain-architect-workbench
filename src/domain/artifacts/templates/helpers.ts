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

export function escapeTableCell(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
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
