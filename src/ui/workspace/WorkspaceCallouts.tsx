"use client";

import { tierLabel } from "@/domain/tier";
import type { TaskDetail } from "@/domain/types";
import { Callout } from "../Callout";
import { isAiFallbackOutcome } from "../format";

/**
 * Persistent Task Workspace banners. Both the pack/Tier mismatch and the
 * current Revision's AI Tailoring fallback notice stay visible across every
 * workspace view and while viewing an earlier Revision.
 */
export function WorkspaceCallouts({ detail }: { detail: TaskDetail }) {
  const latestRevision = detail.latestRevision;
  const aiFallback = isAiFallbackOutcome(latestRevision.aiTailoring.outcome);

  return (
    <>
      {detail.packTierMismatch ? (
        <Callout tone="caution" role="status" ariaLabel="Output Pack Tier mismatch">
          <p className="font-semibold">Output Pack Tier mismatch</p>
          <p className="mt-1">
            The current Output Pack (Revision {latestRevision.number}) was generated for{" "}
            <strong className="font-semibold">{tierLabel(latestRevision.packTier)}</strong>, but
            the effective Tier is{" "}
            <strong className="font-semibold">{tierLabel(detail.effectiveTier)}</strong>. This
            notice remains until a later Revision&apos;s pack Tier matches the effective Tier.
            Viewing, editing, copying, and exporting the Output Pack remain available.
          </p>
        </Callout>
      ) : null}

      {aiFallback ? (
        <Callout tone="caution" role="status" ariaLabel="AI Tailoring fallback">
          <p className="font-semibold">
            {latestRevision.aiTailoring.outcome === "partial_fallback"
              ? "AI Tailoring fell back to deterministic content for some Artifacts"
              : "AI Tailoring fell back to deterministic content for all Artifacts"}
          </p>
          <p className="mt-1">
            Current Revision {latestRevision.number} requested AI Tailoring with model{" "}
            <code className="rounded bg-caution-surface px-1.5 py-0.5 font-mono text-[11px] ring-1 ring-caution-rule">
              {latestRevision.aiTailoring.model ?? "unknown"}
            </code>
            .{" "}
            {latestRevision.aiTailoring.tailoredKeys.length > 0 ? (
              <>
                {latestRevision.aiTailoring.tailoredKeys.length} of{" "}
                {latestRevision.aiTailoring.tailoredKeys.length +
                  latestRevision.aiTailoring.fallenBackKeys.length}{" "}
                Artifacts were tailored;{" "}
              </>
            ) : null}
            Fallen-back Artifacts:{" "}
            <span className="font-mono text-[11px]">
              {latestRevision.aiTailoring.fallenBackKeys.join(", ") || "None"}
            </span>
            . The complete Deterministic Pack is intact for every Artifact and earlier Revisions
            are unchanged.
          </p>
        </Callout>
      ) : null}
    </>
  );
}
