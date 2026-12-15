"use client";

import { ARTIFACT_GROUPS, type ArtifactSnapshot } from "@/domain/types";
import { cn } from "../cn";

function groupedArtifacts(artifacts: ArtifactSnapshot[]) {
  return ARTIFACT_GROUPS.map((group) => ({
    group: group.slug,
    label: group.label,
    artifacts: artifacts.filter((artifact) => artifact.group === group.slug),
  })).filter((group) => group.artifacts.length > 0);
}

export function ArtifactNavigator({
  artifacts,
  selectedKey,
  onSelect,
}: {
  artifacts: ArtifactSnapshot[];
  selectedKey: string;
  onSelect(key: string): void;
}) {
  const groups = groupedArtifacts(artifacts);
  return (
    <nav aria-label="Artifact navigator" className="space-y-5">
      {groups.map((group) => (
        <div key={group.group}>
          <h2 className="flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.18em] text-ink-muted">
            <span>{group.label}</span>
            <span aria-hidden="true" className="h-px flex-1 bg-rule" />
            <span className="tabular-nums">{group.artifacts.length}</span>
          </h2>
          <ul className="mt-2 space-y-0.5">
            {group.artifacts.map((artifact) => {
              const isSelected = artifact.key === selectedKey;
              return (
                <li key={artifact.key}>
                  <button
                    type="button"
                    onClick={() => onSelect(artifact.key)}
                    aria-current={isSelected ? "true" : undefined}
                    className={cn(
                      "flex w-full items-start gap-3 rounded-md border px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus",
                      isSelected
                        ? "border-primary/30 bg-primary-soft text-ink"
                        : "border-transparent text-ink-muted hover:bg-surface-muted hover:text-ink",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mt-0.5 font-mono text-[11px] tabular-nums",
                        isSelected ? "text-primary" : "text-ink-muted",
                      )}
                    >
                      {String(artifact.position).padStart(2, "0")}
                    </span>
                    <span className="font-serif text-[15px] font-medium leading-snug">
                      {artifact.title}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
