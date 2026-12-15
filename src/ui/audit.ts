import { isTier, tierLabel } from "@/domain/tier";
import type { AuditEvent, AuditEventType } from "@/domain/types";
import { revisionSourceLabel } from "./format";

export interface AuditDetailLine {
  label?: string;
  text: string;
}

export function auditEventLabel(type: AuditEventType): string {
  switch (type) {
    case "task_created":
      return "Task created";
    case "pack_generated":
      return "Output Pack generated";
    case "tier_overridden":
      return "Tier Override set";
    case "tier_override_cleared":
      return "Tier Override cleared";
    case "artifact_edited":
      return "Artifact edited";
    case "revision_restored":
      return "Revision restored";
    default:
      return type;
  }
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function tierText(value: unknown): string | null {
  return isTier(value) ? tierLabel(value) : null;
}

function fallbackDetails(details: Record<string, unknown>): AuditDetailLine[] {
  return Object.entries(details).map(([key, value]) => ({
    label: key,
    text: typeof value === "string" ? value : JSON.stringify(value),
  }));
}

function aiOutcomeText(value: unknown): string {
  switch (value) {
    case "not_requested":
      return "Not requested";
    case "applied":
      return "Applied";
    case "partial_fallback":
      return "Partially tailored with Fallback";
    case "fallback":
      return "Fallback to Deterministic Pack";
    default:
      return asString(value) ?? "Unknown";
  }
}

/**
 * Turns the stored Audit Trail event details into human-readable lines. The
 * detail keys are the stable convention produced by the application services.
 */
export function auditEventDetails(event: AuditEvent): AuditDetailLine[] {
  const details = event.details;
  switch (event.type) {
    case "task_created": {
      const lines: AuditDetailLine[] = [];
      const effectiveTier = tierText(details.effectiveTier);
      const tierRecommendation = tierText(details.tierRecommendation);
      const totalScore = asNumber(details.totalScore);
      if (effectiveTier) lines.push({ label: "Effective Tier", text: effectiveTier });
      if (tierRecommendation) lines.push({ label: "Tier Recommendation", text: tierRecommendation });
      if (totalScore !== null) lines.push({ label: "Total score", text: `${totalScore} / 21` });
      const override = asRecord(details.override);
      const overrideTier = override ? tierText(override.tier) : null;
      const justification = override ? asString(override.justification) : null;
      if (overrideTier) {
        lines.push({ label: "Initial Tier Override", text: overrideTier });
        if (justification) {
          lines.push({ label: "Justification", text: justification });
        }
      } else {
        lines.push({ text: "No initial Tier Override." });
      }
      return lines.length > 0 ? lines : fallbackDetails(details);
    }
    case "pack_generated": {
      const lines: AuditDetailLine[] = [];
      const revisionNumber = asNumber(details.revisionNumber) ?? event.revisionNumber;
      const packTier = tierText(details.packTier);
      const source = asString(details.source);
      if (revisionNumber !== null) {
        const parts = [`Revision ${revisionNumber}`];
        if (packTier) parts.push(`Pack Tier: ${packTier}`);
        if (source) parts.push(`Source: ${revisionSourceLabel(source)}`);
        lines.push({ text: parts.join(" · ") });
      }
      if (details.aiOutcome !== undefined) {
        lines.push({ label: "AI Tailoring", text: aiOutcomeText(details.aiOutcome) });
      }
      return lines.length > 0 ? lines : fallbackDetails(details);
    }
    case "tier_overridden": {
      const fromTier = tierText(details.fromTier);
      const toTier = tierText(details.toTier);
      const justification = asString(details.justification);
      const lines: AuditDetailLine[] = [];
      if (fromTier && toTier) {
        lines.push({ label: "Tier", text: `${fromTier} → ${toTier}` });
      }
      if (justification) {
        lines.push({ label: "Justification", text: justification });
      }
      return lines.length > 0 ? lines : fallbackDetails(details);
    }
    case "tier_override_cleared": {
      const fromTier = tierText(details.fromTier);
      const toTier = tierText(details.toTier);
      const lines: AuditDetailLine[] = [];
      if (fromTier && toTier) {
        lines.push({ label: "Tier", text: `${fromTier} → ${toTier}` });
        lines.push({
          text: `Effective Tier returned to the Tier Recommendation (${toTier}).`,
        });
      }
      return lines.length > 0 ? lines : fallbackDetails(details);
    }
    case "artifact_edited": {
      const lines: AuditDetailLine[] = [];
      const artifactKey = asString(details.artifactKey);
      const baseRevisionNumber = asNumber(details.baseRevisionNumber);
      const revisionNumber = asNumber(details.revisionNumber) ?? event.revisionNumber;
      if (artifactKey) lines.push({ label: "Artifact", text: artifactKey });
      if (revisionNumber !== null) {
        lines.push({
          label: "Revision",
          text:
            baseRevisionNumber !== null
              ? `${revisionNumber} (from Revision ${baseRevisionNumber})`
              : String(revisionNumber),
        });
      }
      return lines.length > 0 ? lines : fallbackDetails(details);
    }
    case "revision_restored": {
      const lines: AuditDetailLine[] = [];
      const sourceRevisionNumber = asNumber(details.sourceRevisionNumber);
      const revisionNumber = asNumber(details.revisionNumber) ?? event.revisionNumber;
      const packTier = tierText(details.packTier);
      if (sourceRevisionNumber !== null && revisionNumber !== null) {
        lines.push({
          label: "Restored",
          text: `Revision ${sourceRevisionNumber} as Revision ${revisionNumber}`,
        });
      }
      if (packTier) lines.push({ label: "Pack Tier", text: packTier });
      return lines.length > 0 ? lines : fallbackDetails(details);
    }
    default:
      return fallbackDetails(details);
  }
}
