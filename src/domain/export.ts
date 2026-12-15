import { strToU8, zipSync } from "fflate";

import { aiOutcomeLabel, revisionSourceLabel } from "./revisionLabels";
import { MAX_TOTAL_SCORE, SCORING_FACTORS, type FactorKey, type FactorScores } from "./scoring";
import { hasPackTierMismatch, tierLabel, type Tier, type TierOverride } from "./tier";
import type {
  AiTailoringMetadata,
  ArtifactGroup,
  ArtifactSnapshot,
  RevisionSource,
} from "./types";

export type ExportFormat = "zip" | "markdown";

export const APP_NAME = "Domain Architect Workbench";
export const APP_VERSION = "1.0.0";
export const MANIFEST_SCHEMA_VERSION = 1;

const SLUG_MAX_LENGTH = 48;

/**
 * Derives the filename slug for a Task title: lowercased, non-alphanumeric runs
 * replaced by single hyphens, leading/trailing hyphens trimmed, truncated to 48
 * characters with any trailing hyphen exposed by truncation removed, and the
 * fallback `task` when no alphanumeric characters remain.
 */
export function slugifyTaskTitle(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const truncated = slug.slice(0, SLUG_MAX_LENGTH).replace(/-+$/g, "");
  return truncated.length > 0 ? truncated : "task";
}

/** Export file name for one Artifact: catalog position padded to two digits plus its key. */
export function artifactFilename(artifact: { position: number; key: string }): string {
  return `${String(artifact.position).padStart(2, "0")}-${artifact.key}.md`;
}

/** The subset of Task detail shared by export naming and the Task Report title. */
export interface ExportFilenameDetail {
  title: string;
  latestRevisionNumber: number;
  latestRevision: { packTier: Tier };
}

/**
 * Base filename shared by both export formats. The Tier comes from the
 * exported Revision's pack Tier, never the Task's effective Tier.
 */
export function exportFileBaseName(
  taskTitle: string,
  revision: { number: number; packTier: Tier },
): string {
  return `${slugifyTaskTitle(taskTitle)}-${revision.packTier}-r${revision.number}`;
}

export function exportFilename(
  taskTitle: string,
  revision: { number: number; packTier: Tier },
  format: ExportFormat,
): string {
  return `${exportFileBaseName(taskTitle, revision)}.${format === "zip" ? "zip" : "md"}`;
}

/** The Task fields an export needs; a TaskRecord or TaskDetail is assignable. */
export interface ExportTask {
  id: string;
  title: string;
  rawRequest: string;
  desiredOutcome: string | null;
  requester: string | null;
  affectedSystems: readonly string[];
  constraints: string | null;
  factorScores: FactorScores;
  totalScore: number;
  tierRecommendation: Tier;
  tierOverride: TierOverride | null;
  effectiveTier: Tier;
  createdAt: string;
  updatedAt: string;
}

/** The Revision fields an export needs; a RevisionDetail is assignable. */
export interface ExportRevision {
  number: number;
  source: RevisionSource;
  baseRevisionNumber: number | null;
  packTier: Tier;
  createdAt: string;
  aiTailoring: AiTailoringMetadata;
  artifacts: readonly ArtifactSnapshot[];
}

export interface ExportManifestRating {
  key: FactorKey;
  label: string;
  rating: number;
  anchor: string;
}

export interface ExportManifestArtifact {
  position: number;
  key: string;
  title: string;
  group: ArtifactGroup;
  filename: string;
}

export interface ExportManifest {
  app: { name: string; version: string };
  manifestSchemaVersion: number;
  exportedAt: string;
  task: {
    id: string;
    title: string;
    rawRequest: string;
    desiredOutcome: string | null;
    requester: string | null;
    affectedSystems: string[];
    constraints: string | null;
    createdAt: string;
    updatedAt: string;
  };
  sizing: {
    ratings: ExportManifestRating[];
    totalScore: number;
    maxScore: number;
    tierRecommendation: Tier;
    tierOverride: {
      tier: Tier;
      tierLabel: string;
      justification: string;
      decidedAt: string;
    } | null;
    effectiveTier: Tier;
  };
  revision: {
    number: number;
    source: RevisionSource;
    baseRevisionNumber: number | null;
    packTier: Tier;
    packTierLabel: string;
    createdAt: string;
    aiTailoring: AiTailoringMetadata;
  };
  packTierMismatch: boolean;
  artifacts: ExportManifestArtifact[];
}

/** Returns Artifacts in catalog order, shared by exports and the Task Report. */
export function orderedArtifacts(artifacts: readonly ArtifactSnapshot[]): ArtifactSnapshot[] {
  return [...artifacts].sort((left, right) => left.position - right.position);
}

function buildRatings(factorScores: FactorScores): ExportManifestRating[] {
  return SCORING_FACTORS.map((factor) => {
    const rating = factorScores[factor.key];
    return {
      key: factor.key,
      label: factor.label,
      rating,
      anchor: factor.anchors[rating] ?? "",
    };
  });
}

/**
 * Builds the self-describing manifest for a ZIP export. The Revision's pack
 * Tier is reported separately from the Task's effective Tier, with an explicit
 * `packTierMismatch` flag so a mismatched export is self-describing.
 */
export function buildExportManifest(input: {
  task: ExportTask;
  revision: ExportRevision;
  exportedAt: string;
}): ExportManifest {
  const { task, revision, exportedAt } = input;
  const artifacts = orderedArtifacts(revision.artifacts);
  return {
    app: { name: APP_NAME, version: APP_VERSION },
    manifestSchemaVersion: MANIFEST_SCHEMA_VERSION,
    exportedAt,
    task: {
      id: task.id,
      title: task.title,
      rawRequest: task.rawRequest,
      desiredOutcome: task.desiredOutcome,
      requester: task.requester,
      affectedSystems: [...task.affectedSystems],
      constraints: task.constraints,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
    },
    sizing: {
      ratings: buildRatings(task.factorScores),
      totalScore: task.totalScore,
      maxScore: MAX_TOTAL_SCORE,
      tierRecommendation: task.tierRecommendation,
      tierOverride: task.tierOverride
        ? {
            tier: task.tierOverride.tier,
            tierLabel: tierLabel(task.tierOverride.tier),
            justification: task.tierOverride.justification,
            decidedAt: task.tierOverride.decidedAt,
          }
        : null,
      effectiveTier: task.effectiveTier,
    },
    revision: {
      number: revision.number,
      source: revision.source,
      baseRevisionNumber: revision.baseRevisionNumber,
      packTier: revision.packTier,
      packTierLabel: tierLabel(revision.packTier),
      createdAt: revision.createdAt,
      aiTailoring: {
        requested: revision.aiTailoring.requested,
        outcome: revision.aiTailoring.outcome,
        model: revision.aiTailoring.model,
        tailoredKeys: [...revision.aiTailoring.tailoredKeys],
        fallenBackKeys: [...revision.aiTailoring.fallenBackKeys],
        message: revision.aiTailoring.message,
      },
    },
    packTierMismatch: hasPackTierMismatch(task.effectiveTier, revision.packTier),
    artifacts: artifacts.map((artifact) => ({
      position: artifact.position,
      key: artifact.key,
      title: artifact.title,
      group: artifact.group,
      filename: artifactFilename(artifact),
    })),
  };
}

export function serializeExportManifest(manifest: ExportManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/**
 * Builds the ZIP archive bytes: one stored-Markdown file per Artifact in
 * catalog order, then the self-describing manifest at the archive root.
 */
export function buildExportZip(input: {
  task: ExportTask;
  revision: ExportRevision;
  exportedAt: string;
}): Uint8Array<ArrayBuffer> {
  const files: Record<string, Uint8Array> = {};
  for (const artifact of orderedArtifacts(input.revision.artifacts)) {
    files[artifactFilename(artifact)] = strToU8(artifact.markdown);
  }
  const manifest = buildExportManifest(input);
  files["manifest.json"] = strToU8(serializeExportManifest(manifest));
  return zipSync(files);
}

function keyList(keys: readonly string[]): string {
  return keys.map((key) => `\`${key}\``).join(", ");
}

function artifactKeysLine(label: string, keys: readonly string[]): string {
  return keys.length > 0
    ? `- **${label} (${keys.length}):** ${keyList(keys)}`
    : `- **${label}:** None`;
}

/**
 * Builds the single combined Markdown export: self-describing Task, scoring,
 * and Revision metadata, a catalog-order table of contents, then every stored
 * Artifact body verbatim in catalog order separated by horizontal rules.
 */
export function buildCombinedMarkdown(input: {
  task: ExportTask;
  revision: ExportRevision;
  exportedAt?: string;
}): string {
  const { task, revision, exportedAt } = input;
  const artifacts = orderedArtifacts(revision.artifacts);
  const ratings = buildRatings(task.factorScores);
  const ai = revision.aiTailoring;

  const metadata: string[] = [
    `- **Requester:** ${task.requester ?? "Not provided"}`,
    `- **Task created:** ${task.createdAt}`,
    `- **Effective Tier:** ${tierLabel(task.effectiveTier)} (\`${task.effectiveTier}\`)`,
    `- **Pack Tier:** ${tierLabel(revision.packTier)} (\`${revision.packTier}\`)`,
    `- **Tier Recommendation:** ${tierLabel(task.tierRecommendation)} (\`${task.tierRecommendation}\`)`,
    `- **Total score:** ${task.totalScore} / ${MAX_TOTAL_SCORE}`,
    task.tierOverride
      ? `- **Tier Override:** ${tierLabel(task.tierOverride.tier)} (\`${task.tierOverride.tier}\`) — ${task.tierOverride.justification} (decided ${task.tierOverride.decidedAt})`
      : "- **Tier Override:** None",
    `- **Revision:** ${revision.number}`,
    `- **Revision source:** ${revisionSourceLabel(revision.source)} (\`${revision.source}\`)`,
    `- **Revision created:** ${revision.createdAt}`,
    `- **AI Tailoring:** ${aiOutcomeLabel(ai.outcome)} (\`${ai.outcome}\`)`,
    `- **AI Tailoring model:** ${ai.model !== null ? `\`${ai.model}\`` : "None"}`,
    artifactKeysLine("AI tailored Artifacts", ai.tailoredKeys),
    artifactKeysLine("AI fallen-back Artifacts", ai.fallenBackKeys),
  ];
  if (ai.message !== null) {
    metadata.push(`- **AI Tailoring note:** ${ai.message}`);
  }
  if (exportedAt !== undefined) {
    metadata.push(`- **Exported:** ${exportedAt}`);
  }

  const section: string[] = [
    `# ${task.title} — Output Pack`,
    "",
    "## Task Metadata",
    "",
    ...metadata,
  ];

  if (hasPackTierMismatch(task.effectiveTier, revision.packTier)) {
    section.push(
      "",
      `> **Pack/Tier mismatch:** this Output Pack (Revision ${revision.number}) was generated for ${tierLabel(revision.packTier)} (\`${revision.packTier}\`), while the Task's effective Tier is ${tierLabel(task.effectiveTier)} (\`${task.effectiveTier}\`).`,
    );
  }

  section.push(
    "",
    "## Sizing",
    "",
    "| Scoring Factor | Rating | Anchor |",
    "| --- | --- | --- |",
    ...ratings.map((rating) => `| ${rating.label} | ${rating.rating} | ${rating.anchor} |`),
    "",
    "## Table of Contents",
    "",
    ...artifacts.map((artifact, index) => `${index + 1}. ${artifact.title} (\`${artifact.key}\`)`),
  );

  let document = section.join("\n");
  for (const artifact of artifacts) {
    document += `\n\n---\n\n${artifact.markdown}`;
  }
  if (!document.endsWith("\n")) {
    document += "\n";
  }
  return document;
}
