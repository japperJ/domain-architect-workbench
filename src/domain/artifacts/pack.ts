import { scoreIntake } from "../scoring";
import { resolveEffectiveTier, type TierOverride } from "../tier";
import type { ArtifactSnapshot, Intake } from "../types";
import { artifactsForTier } from "./catalog";
import type { ArtifactContext } from "./types";

/** Builds the pure template context for an Intake and optional Tier Override. */
export function createArtifactContext(
  intake: Intake,
  tierOverride: TierOverride | null,
): ArtifactContext {
  const { totalScore, tierRecommendation } = scoreIntake(intake.factorScores);
  return {
    ...intake,
    totalScore,
    tierRecommendation,
    tierOverride,
    effectiveTier: resolveEffectiveTier(tierRecommendation, tierOverride),
  };
}

/**
 * Builds the Deterministic Pack for the effective Tier as ordered Artifact
 * snapshots. The same Intake and effective Tier always produce identical Markdown.
 */
export function buildDeterministicPack(ctx: ArtifactContext): ArtifactSnapshot[] {
  return artifactsForTier(ctx.effectiveTier).map((definition) => ({
    key: definition.key,
    title: definition.title,
    group: definition.group,
    position: definition.position,
    markdown: definition.render(ctx),
  }));
}
