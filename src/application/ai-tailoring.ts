import { getArtifactDefinition } from "@/domain/artifacts/catalog";
import { validateStructure } from "@/domain/artifacts/structure";
import type { ArtifactContext, ArtifactDefinition } from "@/domain/artifacts/types";
import { factorRatings } from "@/domain/scoring";
import { tierLabel } from "@/domain/tier";
import type { AiOutcome, AiTailoringMetadata, ArtifactSnapshot } from "@/domain/types";
import type { AiClient } from "./ports";

export const DETERMINISTIC_MARKDOWN_OPEN = "<deterministic_artifact_markdown>";
export const DETERMINISTIC_MARKDOWN_CLOSE = "</deterministic_artifact_markdown>";

export interface TailoringPromptInput {
  ctx: ArtifactContext;
  definition: ArtifactDefinition;
  deterministicMarkdown: string;
}

export interface TailoringPrompt {
  system: string;
  user: string;
}

function valueOrNotProvided(value: string | null): string {
  return value ?? "Not provided";
}

/**
 * Builds the system and user messages for one Artifact's AI Tailoring call.
 * The prompt carries the Task summary, Intake scores and Tier decision, the
 * Artifact's key/title/purpose/required headings, and its Deterministic Pack
 * Markdown, with instructions that protect structure and prohibit invented facts.
 */
export function buildTailoringPrompt({
  ctx,
  definition,
  deterministicMarkdown,
}: TailoringPromptInput): TailoringPrompt {
  const system = [
    "You are a domain architect editing one Artifact in an Output Pack.",
    "Follow these rules strictly:",
    "- Enrich only the narrative content of the supplied Artifact Markdown while preserving its facts.",
    "- Keep the Artifact's title heading as the first line and keep every required heading at the same level and in the same order.",
    "- Do not add, remove, or reorder top-level sections. Extra subheadings inside required sections are allowed.",
    "- Do not invent facts, names, dates, owners, vendors, metrics, or commitments. Unknowns must remain explicit \"To confirm:\" prompts.",
    "- Return Markdown only: no commentary, no explanation, and no outer code fence.",
  ].join("\n");

  const ratings = factorRatings(ctx.factorScores);
  const affectedSystems =
    ctx.affectedSystems.length > 0
      ? ctx.affectedSystems.map((entry) => `  - ${entry}`).join("\n")
      : "  - None provided";
  const tierOverride = ctx.tierOverride
    ? `${tierLabel(ctx.tierOverride.tier)} — justification: ${ctx.tierOverride.justification}`
    : "None";

  const user = [
    `Artifact key: ${definition.key}`,
    `Artifact title: ${definition.title}`,
    `Artifact purpose: ${definition.purpose}`,
    "",
    "Task summary",
    `Title: ${ctx.title}`,
    "Raw Request:",
    ctx.rawRequest,
    `Desired Outcome: ${valueOrNotProvided(ctx.desiredOutcome)}`,
    `Requester: ${valueOrNotProvided(ctx.requester)}`,
    "Affected Systems & Teams:",
    affectedSystems,
    `Known Constraints: ${valueOrNotProvided(ctx.constraints)}`,
    "",
    "Intake scores and Tier decision",
    `Total score: ${ctx.totalScore} / 21`,
    `Tier Recommendation: ${tierLabel(ctx.tierRecommendation)}`,
    `Tier Override: ${tierOverride}`,
    `Effective Tier: ${tierLabel(ctx.effectiveTier)}`,
    "Scoring Factors:",
    ...ratings.map(
      (rating) => `- ${rating.label}: ${rating.rating} / 3 — ${rating.anchor}`,
    ),
    "",
    "Required structure",
    `Title heading: # ${definition.title}`,
    "Required headings in order:",
    ...definition.requiredHeadings.map(
      (heading) => `  - ${"#".repeat(heading.level)} ${heading.text}`,
    ),
    "",
    "Deterministic Artifact Markdown (rewrite this):",
    DETERMINISTIC_MARKDOWN_OPEN,
    deterministicMarkdown.trim(),
    DETERMINISTIC_MARKDOWN_CLOSE,
  ].join("\n");

  return { system, user };
}

export interface TailorPackInput {
  pack: readonly ArtifactSnapshot[];
  ctx: ArtifactContext;
  client: AiClient;
  model: string;
  definitionFor?: (key: string) => ArtifactDefinition | undefined;
}

export interface TailorPackResult {
  artifacts: ArtifactSnapshot[];
  aiTailoring: AiTailoringMetadata;
}

function artifactNoun(count: number): string {
  return count === 1 ? "Artifact" : "Artifacts";
}

function summarizeOutcome(
  outcome: AiOutcome,
  tailoredCount: number,
  fallenBackCount: number,
  total: number,
): string {
  const noun = artifactNoun(total);
  if (outcome === "applied") {
    return `All ${total} ${noun} tailored.`;
  }
  if (outcome === "fallback") {
    return `All ${total} ${noun} fell back to deterministic content.`;
  }
  return `${tailoredCount} of ${total} ${noun} tailored; ${fallenBackCount} fell back to deterministic content.`;
}

/**
 * Tailors a fully built Deterministic Pack sequentially in catalog order. Each
 * Artifact call is independent: any provider failure or Structure Validation
 * failure falls back to that Artifact's deterministic Markdown, and the use
 * case always returns a complete pack plus full AI Tailoring metadata. Reusable
 * for both initial Generation and Regeneration.
 */
export async function tailorPack({
  pack,
  ctx,
  client,
  model,
  definitionFor = getArtifactDefinition,
}: TailorPackInput): Promise<TailorPackResult> {
  const artifacts: ArtifactSnapshot[] = [];
  const tailoredKeys: string[] = [];
  const fallenBackKeys: string[] = [];

  for (const snapshot of pack) {
    const definition = definitionFor(snapshot.key);
    if (!definition) {
      artifacts.push({ ...snapshot });
      fallenBackKeys.push(snapshot.key);
      continue;
    }

    try {
      const prompt = buildTailoringPrompt({
        ctx,
        definition,
        deterministicMarkdown: snapshot.markdown,
      });
      const content = await client.complete(prompt);
      const validation = validateStructure(content, definition);
      if (!validation.ok) {
        artifacts.push({ ...snapshot });
        fallenBackKeys.push(snapshot.key);
        continue;
      }
      // Only Markdown changes; key, title, group, and position always come
      // from the Deterministic Pack snapshot.
      artifacts.push({ ...snapshot, markdown: validation.markdown });
      tailoredKeys.push(snapshot.key);
    } catch {
      artifacts.push({ ...snapshot });
      fallenBackKeys.push(snapshot.key);
    }
  }

  const total = pack.length;
  const allTailored = total > 0 && tailoredKeys.length === total;
  const noneTailored = tailoredKeys.length === 0;
  const outcome: AiOutcome = allTailored
    ? "applied"
    : noneTailored
      ? "fallback"
      : "partial_fallback";

  return {
    artifacts,
    aiTailoring: {
      requested: true,
      outcome,
      model,
      tailoredKeys,
      fallenBackKeys,
      message: summarizeOutcome(outcome, tailoredKeys.length, fallenBackKeys.length, total),
    },
  };
}
