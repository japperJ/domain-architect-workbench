import type { ArtifactSnapshot, RevisionDetail, TaskDetail } from "@/domain/types";

export type WorkspaceView = "overview" | "output-pack" | "revisions";

export const WORKSPACE_TABS = [
  { id: "overview", label: "Overview" },
  { id: "output-pack", label: "Output Pack" },
  { id: "revisions", label: "Revisions" },
] as const satisfies readonly { id: WorkspaceView; label: string }[];

export type WorkspaceState =
  | { status: "loading" }
  | { status: "ready"; detail: TaskDetail }
  | { status: "not-found" }
  | { status: "error"; message: string };

export interface SavedArtifactNotice {
  artifactKey: string;
  revisionNumber: number;
}

export interface CopyNotice {
  artifactKey: string;
  revisionNumber: number;
  status: "copied" | "error";
  message: string;
}

/** Keeps the selected Artifact key when it exists in the snapshot, else picks the first. */
export function selectedKeyForArtifacts(
  currentKey: string | null,
  artifacts: readonly ArtifactSnapshot[],
): string | null {
  if (currentKey !== null && artifacts.some((artifact) => artifact.key === currentKey)) {
    return currentKey;
  }
  return artifacts[0]?.key ?? null;
}

export function selectedKeyForLatestRevision(
  currentKey: string | null,
  detail: TaskDetail,
): string | null {
  return selectedKeyForArtifacts(currentKey, detail.latestRevision.artifacts);
}

export function selectedKeyForRevision(
  currentKey: string | null,
  revision: RevisionDetail,
): string | null {
  return selectedKeyForArtifacts(currentKey, revision.artifacts);
}
