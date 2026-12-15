import { describe, expect, it } from "vitest";

import type { ArtifactSnapshot, RevisionDetail, TaskDetail } from "@/domain/types";
import {
  CLOSED_ARTIFACT_EDITOR,
  artifactEditorReducer,
  copyConfirmationMessage,
  resolveDisplayedCopyMarkdown,
} from "@/ui/artifactEditing";
import {
  selectedKeyForArtifacts,
  selectedKeyForLatestRevision,
  selectedKeyForRevision,
} from "@/ui/workspace/revisionState";

function snapshot(key: string, markdown = `# ${key}\n\nBody.`): ArtifactSnapshot {
  return {
    key,
    title: key,
    group: "core",
    position: 1,
    markdown,
  };
}

function revision(number: number, artifacts: ArtifactSnapshot[]): RevisionDetail {
  return {
    taskId: "t1",
    number,
    source: "generated",
    baseRevisionNumber: null,
    packTier: "quick-change",
    createdAt: "2026-01-01T00:00:00.000Z",
    aiTailoring: {
      requested: false,
      outcome: "not_requested",
      model: null,
      tailoredKeys: [],
      fallenBackKeys: [],
      message: null,
    },
    artifacts,
  };
}

describe("workspace selection transitions", () => {
  const artifacts = [snapshot("task-brief"), snapshot("sizing-rationale")];

  it("keeps a selected key that exists in the displayed snapshot and falls back to the first Artifact", () => {
    expect(selectedKeyForArtifacts("sizing-rationale", artifacts)).toBe("sizing-rationale");
    expect(selectedKeyForArtifacts("missing", artifacts)).toBe("task-brief");
    expect(selectedKeyForArtifacts(null, artifacts)).toBe("task-brief");
    expect(selectedKeyForArtifacts("task-brief", [])).toBeNull();
  });

  it("selects keys against a new latest Revision and against viewed earlier snapshots", () => {
    const latest = {
      latestRevision: revision(3, [snapshot("task-brief")]),
    } as unknown as TaskDetail;
    expect(selectedKeyForLatestRevision("sizing-rationale", latest)).toBe("task-brief");
    expect(selectedKeyForLatestRevision("task-brief", latest)).toBe("task-brief");

    const earlier = revision(1, [snapshot("sizing-rationale"), snapshot("review-checklist")]);
    expect(selectedKeyForRevision("sizing-rationale", earlier)).toBe("sizing-rationale");
    expect(selectedKeyForRevision("task-brief", earlier)).toBe("sizing-rationale");
  });
});

describe("displayed Copy Markdown source", () => {
  const artifact = snapshot("task-brief", "# Task Brief\n\nStored Revision content.");
  const editor = artifactEditorReducer(CLOSED_ARTIFACT_EDITOR, {
    type: "open",
    artifactKey: "task-brief",
    markdown: "# Task Brief\n\nStored Revision content.",
  });
  const dirtyEditor = artifactEditorReducer(editor, {
    type: "change",
    draft: "# Draft Brief\n\n  Unsaved draft with trailing spaces  ",
  });

  it("copies the unsaved draft exactly while editing the displayed Artifact", () => {
    const copy = resolveDisplayedCopyMarkdown(artifact, dirtyEditor, true);
    expect(copy).toEqual({
      markdown: "# Draft Brief\n\n  Unsaved draft with trailing spaces  ",
      fromDraft: true,
    });
    expect(copyConfirmationMessage("Task Brief", 2, true)).toBe(
      "Copied Markdown for “Task Brief” (unsaved draft for Revision 2).",
    );
  });

  it("copies the stored displayed Revision Markdown when not editing or reading an earlier Revision", () => {
    expect(resolveDisplayedCopyMarkdown(artifact, dirtyEditor, false)).toEqual({
      markdown: artifact.markdown,
      fromDraft: false,
    });
    expect(resolveDisplayedCopyMarkdown(artifact, CLOSED_ARTIFACT_EDITOR, true)).toEqual({
      markdown: artifact.markdown,
      fromDraft: false,
    });
    expect(copyConfirmationMessage("Task Brief", 1, false)).toBe(
      "Copied Markdown for “Task Brief” (Revision 1).",
    );
  });
});
