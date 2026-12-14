import type { Tier } from "../tier";
import type { ArtifactGroup } from "../types";
import { CORE_ARTIFACT_DEFINITIONS } from "./definitions/core";
import { MAJOR_ARTIFACT_DEFINITIONS } from "./definitions/major";
import { STANDARD_ARTIFACT_DEFINITIONS } from "./definitions/standard";
import type { ArtifactDefinition } from "./types";

/** The ordered, cumulative Artifact Catalog. Positions run from 1 upward. */
export const ARTIFACT_CATALOG: readonly ArtifactDefinition[] = [
  ...CORE_ARTIFACT_DEFINITIONS,
  ...STANDARD_ARTIFACT_DEFINITIONS,
  ...MAJOR_ARTIFACT_DEFINITIONS,
];

const TIER_GROUPS: Record<Tier, readonly ArtifactGroup[]> = {
  "quick-change": ["core"],
  "standard-change": ["core", "standard"],
  "major-implementation": ["core", "standard", "major"],
};

export function getArtifactDefinition(key: string): ArtifactDefinition | undefined {
  return ARTIFACT_CATALOG.find((definition) => definition.key === key);
}

export function artifactsForTier(tier: Tier): ArtifactDefinition[] {
  const groups = TIER_GROUPS[tier];
  return ARTIFACT_CATALOG.filter((definition) => groups.includes(definition.group));
}
