import type { FactorScores } from "./scoring";
import type { Tier, TierOverride } from "./tier";

export type ArtifactGroup = "core" | "standard" | "major";

export const ARTIFACT_GROUPS = [
  { slug: "core", label: "Core" },
  { slug: "standard", label: "Standard" },
  { slug: "major", label: "Major" },
] as const satisfies readonly { slug: ArtifactGroup; label: string }[];

export function artifactGroupLabel(group: ArtifactGroup): string {
  return ARTIFACT_GROUPS.find((entry) => entry.slug === group)?.label ?? group;
}

export interface ArtifactSnapshot {
  key: string;
  title: string;
  group: ArtifactGroup;
  position: number;
  markdown: string;
}

export interface Intake {
  title: string;
  rawRequest: string;
  desiredOutcome: string | null;
  requester: string | null;
  affectedSystems: string[];
  constraints: string | null;
  factorScores: FactorScores;
}

export type RevisionSource = "generated" | "regenerated" | "edited" | "restored";

export type AiOutcome = "not_requested" | "applied" | "partial_fallback" | "fallback";

export interface AiTailoringMetadata {
  requested: boolean;
  outcome: AiOutcome;
  model: string | null;
  tailoredKeys: string[];
  fallenBackKeys: string[];
  message: string | null;
}

export function notRequestedAiTailoring(): AiTailoringMetadata {
  return {
    requested: false,
    outcome: "not_requested",
    model: null,
    tailoredKeys: [],
    fallenBackKeys: [],
    message: null,
  };
}

/** Copies AI Tailoring metadata verbatim when a Revision carries it forward. */
export function copyAiTailoringMetadata(metadata: AiTailoringMetadata): AiTailoringMetadata {
  return {
    requested: metadata.requested,
    outcome: metadata.outcome,
    model: metadata.model,
    tailoredKeys: [...metadata.tailoredKeys],
    fallenBackKeys: [...metadata.fallenBackKeys],
    message: metadata.message,
  };
}

export interface RevisionSummary {
  number: number;
  source: RevisionSource;
  baseRevisionNumber: number | null;
  packTier: Tier;
  createdAt: string;
  aiTailoring: AiTailoringMetadata;
}

export interface RevisionDetail extends RevisionSummary {
  taskId: string;
  artifacts: ArtifactSnapshot[];
}

export interface AuditEvent {
  id: number;
  taskId: string;
  type: AuditEventType;
  timestamp: string;
  revisionNumber: number | null;
  details: Record<string, unknown>;
}

export type AuditEventType =
  | "task_created"
  | "pack_generated"
  | "tier_overridden"
  | "tier_override_cleared"
  | "artifact_edited"
  | "revision_restored";

export interface TaskSummary {
  id: string;
  title: string;
  effectiveTier: Tier;
  tierRecommendation: Tier;
  hasOverride: boolean;
  latestRevisionNumber: number;
  packTier: Tier;
  updatedAt: string;
}

export interface TaskDetail {
  id: string;
  title: string;
  rawRequest: string;
  desiredOutcome: string | null;
  requester: string | null;
  affectedSystems: string[];
  constraints: string | null;
  factorScores: FactorScores;
  totalScore: number;
  tierRecommendation: Tier;
  tierOverride: TierOverride | null;
  effectiveTier: Tier;
  createdAt: string;
  updatedAt: string;
  latestRevisionNumber: number;
  latestRevision: RevisionDetail;
  revisions: RevisionSummary[];
  auditTrail: AuditEvent[];
  packTierMismatch: boolean;
}
