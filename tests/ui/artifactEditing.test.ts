import { describe, expect, it, vi } from "vitest";

import { ApiClientError } from "@/ui/api";
import {
  CLOSED_ARTIFACT_EDITOR,
  artifactEditorReducer,
  guardDiscard,
  isArtifactEditorDirty,
  isArtifactEditorOpen,
  mapArtifactSaveError,
  resolvePendingDiscard,
  type ArtifactEditorState,
  type PendingGuardedAction,
} from "@/ui/artifactEditing";

function openEditor(artifactKey = "task-brief", markdown = "# Task Brief\n\nOriginal.") {
  return artifactEditorReducer(CLOSED_ARTIFACT_EDITOR, {
    type: "open",
    artifactKey,
    markdown,
  });
}

describe("Artifact editor dirty detection", () => {
  it("is never dirty while the editor is closed", () => {
    expect(isArtifactEditorDirty(CLOSED_ARTIFACT_EDITOR, "# Task Brief\n\nOriginal.")).toBe(false);
  });

  it("is clean when the open draft matches the displayed Revision content", () => {
    const state = openEditor();
    expect(isArtifactEditorOpen(state, "task-brief")).toBe(true);
    expect(isArtifactEditorOpen(state, "sizing-rationale")).toBe(false);
    expect(isArtifactEditorDirty(state, "# Task Brief\n\nOriginal.")).toBe(false);
  });

  it("is dirty as soon as the draft differs from the displayed Revision content", () => {
    const state = artifactEditorReducer(openEditor(), {
      type: "change",
      draft: "# Task Brief\n\nEdited.",
    });
    expect(isArtifactEditorDirty(state, "# Task Brief\n\nOriginal.")).toBe(true);

    const whitespaceOnly = artifactEditorReducer(openEditor(), {
      type: "change",
      draft: "# Task Brief\n\nOriginal. ",
    });
    expect(isArtifactEditorDirty(whitespaceOnly, "# Task Brief\n\nOriginal.")).toBe(true);

    const restored = artifactEditorReducer(state, {
      type: "change",
      draft: "# Task Brief\n\nOriginal.",
    });
    expect(isArtifactEditorDirty(restored, "# Task Brief\n\nOriginal.")).toBe(false);
  });
});

describe("Artifact editor state transitions", () => {
  it("opens with the displayed Markdown and clears any earlier errors", () => {
    const state = openEditor("sizing-rationale", "# Sizing Rationale");
    expect(state).toEqual({
      artifactKey: "sizing-rationale",
      draft: "# Sizing Rationale",
      status: "idle",
      error: null,
      fieldError: null,
    });
  });

  it("updates the draft while editing and clears inline errors as the architect types", () => {
    const failed = artifactEditorReducer(openEditor(), {
      type: "save_failed",
      error: "Server failed.",
      fieldError: "Enter non-empty Markdown for the Artifact.",
    });
    const changed = artifactEditorReducer(failed, {
      type: "change",
      draft: "# New draft",
    });
    expect(changed).toEqual({
      artifactKey: "task-brief",
      draft: "# New draft",
      status: "idle",
      error: null,
      fieldError: null,
    });
    expect(isArtifactEditorDirty(changed, "# Task Brief\n\nOriginal.")).toBe(true);
  });

  it("ignores draft changes while a save is in flight or while the editor is closed", () => {
    expect(artifactEditorReducer(CLOSED_ARTIFACT_EDITOR, { type: "change", draft: "x" })).toBe(
      CLOSED_ARTIFACT_EDITOR,
    );
    const saving = artifactEditorReducer(openEditor(), { type: "save_started" });
    expect(saving.status).toBe("saving");
    const ignored = artifactEditorReducer(saving, { type: "change", draft: "# Changed mid-save" });
    expect(ignored).toBe(saving);
    expect(ignored.draft).toBe("# Task Brief\n\nOriginal.");
  });

  it("keeps the draft and records inline errors when a save fails, returning to idle", () => {
    const dirty = artifactEditorReducer(openEditor(), { type: "change", draft: "   " });
    const saving = artifactEditorReducer(dirty, { type: "save_started" });
    const failed = artifactEditorReducer(saving, {
      type: "save_failed",
      error: null,
      fieldError: "Enter non-empty Markdown for the Artifact.",
    });
    expect(failed).toEqual({
      artifactKey: "task-brief",
      draft: "   ",
      status: "idle",
      error: null,
      fieldError: "Enter non-empty Markdown for the Artifact.",
    });
  });

  it("closes the editor when the matching in-flight save succeeds, but leaves a newer edit session alone", () => {
    const state = openEditor();
    const dirty = artifactEditorReducer(state, { type: "change", draft: "# Saved draft" });

    // A success for a different draft or an editor that is not saving is ignored.
    expect(
      artifactEditorReducer(dirty, {
        type: "save_succeeded",
        artifactKey: "task-brief",
        draft: "# Saved draft",
      }),
    ).toBe(dirty);
    const saving = artifactEditorReducer(dirty, { type: "save_started" });
    const stale = artifactEditorReducer(saving, {
      type: "save_succeeded",
      artifactKey: "task-brief",
      draft: "# Older draft",
    });
    expect(stale).toBe(saving);

    const saved = artifactEditorReducer(saving, {
      type: "save_succeeded",
      artifactKey: "task-brief",
      draft: "# Saved draft",
    });
    expect(saved).toEqual(CLOSED_ARTIFACT_EDITOR);
    expect(isArtifactEditorDirty(saved, "# Task Brief\n\nOriginal.")).toBe(false);
  });

  it("discards the draft by closing the editor regardless of unsaved text", () => {
    const dirty = artifactEditorReducer(openEditor(), { type: "change", draft: "# Throwaway" });
    expect(artifactEditorReducer(dirty, { type: "discard" })).toEqual(CLOSED_ARTIFACT_EDITOR);
    expect(artifactEditorReducer({ ...dirty, status: "saving" }, { type: "discard" })).toEqual(
      CLOSED_ARTIFACT_EDITOR,
    );
  });
});

describe("unsaved-change guard decisions", () => {
  it("lets guarded actions run immediately when the editor is clean", () => {
    const action = vi.fn();
    const decision = guardDiscard(false, null, action, "switching to Overview");
    expect(decision).toEqual({ kind: "proceed" });
    expect(action).not.toHaveBeenCalled();
  });

  it("parks a guarded action behind a confirmation when the editor is dirty", () => {
    const action = vi.fn();
    const decision = guardDiscard(true, null, action, "switching to Overview");
    expect(decision.kind).toBe("confirm");
    if (decision.kind !== "confirm") return;
    expect(decision.pending.description).toBe("switching to Overview");
    expect(action).not.toHaveBeenCalled();
    decision.pending.run();
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("pauses additional guarded actions while a discard confirmation is already open", () => {
    const first = vi.fn();
    const second = vi.fn();
    const existing: PendingGuardedAction = { description: "switching Artifacts", run: first };
    const decision = guardDiscard(true, existing, second, "switching to Overview");
    expect(decision).toEqual({ kind: "paused" });
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
  });

  it("runs the pending action only when the architect confirms and returns nothing on cancel", () => {
    const action = vi.fn();
    const pending: PendingGuardedAction = {
      description: "switching to the Overview view",
      run: action,
    };

    expect(resolvePendingDiscard(pending, "cancel")).toBeNull();
    expect(action).not.toHaveBeenCalled();
    expect(resolvePendingDiscard(null, "discard")).toBeNull();

    const run = resolvePendingDiscard(pending, "discard");
    expect(run).toBe(action);
    expect(action).not.toHaveBeenCalled();
    run?.();
    expect(action).toHaveBeenCalledTimes(1);
  });
});

describe("Artifact save error mapping", () => {
  it("maps a markdown field rejection from the server to the inline field error", () => {
    const error = new ApiClientError(400, "VALIDATION_ERROR", "The Artifact edit contains invalid or missing fields.", {
      markdown: "Enter non-empty Markdown for the Artifact.",
    });
    expect(mapArtifactSaveError(error)).toEqual({
      error: null,
      fieldError: "Enter non-empty Markdown for the Artifact.",
    });
  });

  it("keeps unmapped validation details and general server messages visible inline", () => {
    const withExtra = new ApiClientError(400, "VALIDATION_ERROR", "Invalid edit.", {
      markdown: "Enter non-empty Markdown for the Artifact.",
      extra: "Unknown field.",
    });
    expect(mapArtifactSaveError(withExtra)).toEqual({
      fieldError: "Enter non-empty Markdown for the Artifact.",
      error: "Invalid edit. extra: Unknown field.",
    });

    const onlyExtra = new ApiClientError(400, "VALIDATION_ERROR", "Invalid edit.", {
      artifactKey: "Unknown field.",
    });
    expect(mapArtifactSaveError(onlyExtra)).toEqual({
      fieldError: null,
      error: "Invalid edit. artifactKey: Unknown field.",
    });

    const serverError = new ApiClientError(500, "INTERNAL_ERROR", "An unexpected error occurred.");
    expect(mapArtifactSaveError(serverError)).toEqual({
      error: "An unexpected error occurred.",
      fieldError: null,
    });
  });

  it("uses a retry guidance message for non-API failures", () => {
    const mapped = mapArtifactSaveError(new TypeError("Failed to fetch"));
    expect(mapped.fieldError).toBeNull();
    expect(mapped.error).toMatch(/Could not save the Artifact edit/i);
    expect(mapped.error).toMatch(/try again/i);
  });
});

// Compile-time check that the exported state type stays serializable and explicit.
const exampleState: ArtifactEditorState = CLOSED_ARTIFACT_EDITOR;
void exampleState;
