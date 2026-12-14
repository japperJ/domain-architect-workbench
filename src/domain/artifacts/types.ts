import type { FactorScores } from "../scoring";
import type { Tier, TierOverride } from "../tier";
import type { ArtifactGroup, ArtifactSnapshot, Intake } from "../types";

export interface RequiredHeading {
  readonly level: 2 | 3;
  readonly text: string;
}

export interface ArtifactContext extends Intake {
  totalScore: number;
  tierRecommendation: Tier;
  tierOverride: TierOverride | null;
  effectiveTier: Tier;
}

export interface ArtifactDefinition {
  readonly key: string;
  readonly title: string;
  readonly group: ArtifactGroup;
  readonly position: number;
  readonly purpose: string;
  readonly requiredHeadings: readonly RequiredHeading[];
  readonly includesMermaid: boolean;
  render(ctx: ArtifactContext): string;
}

export type { ArtifactGroup, ArtifactSnapshot, FactorScores, Intake, Tier, TierOverride };
