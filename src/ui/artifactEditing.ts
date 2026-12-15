import type { ArtifactSnapshot } from "@/domain/types";
import { ApiClientError } from "./api";

export interface ArtifactEditorState {
  /** Key of the Artifact being edited, or null when the editor is closed. */
  artifactKey: string | null;
  draft: string;
  status: "idle" | "saving";
  /** Inline save failure not tied to a single field. */
  error: string | null;
  /** Inline Markdown field error returned by server validation. */
  fieldError: string | null;
}

export const CLOSED_ARTIFACT_EDITOR: ArtifactEditorState = {
  artifactKey: null,
  draft: "",
  status: "idle",
  error: null,
  fieldError: null,
};

export type ArtifactEditorAction =
  | { type: "open"; artifactKey: string; markdown: string }
  | { type: "change"; draft: string }
  | { type: "save_started" }
  | { type: "save_failed"; error: string | null; fieldError: string | null }
  | { type: "save_succeeded"; artifactKey: string; draft: string }
  | { type: "discard" };

/**
 * Client-only state for the Artifact Markdown editor. Drafts live here and are
 * never persisted until Save succeeds; discarding or closing resets the editor.
 */
export function artifactEditorReducer(
  state: ArtifactEditorState,
  action: ArtifactEditorAction,
): ArtifactEditorState {
  switch (action.type) {
    case "open":
      return {
        artifactKey: action.artifactKey,
        draft: action.markdown,
        status: "idle",
        error: null,
        fieldError: null,
      };
    case "change":
      if (state.artifactKey === null || state.status === "saving") {
        return state;
      }
      return { ...state, draft: action.draft, error: null, fieldError: null };
    case "save_started":
      if (state.artifactKey === null || state.status === "saving") {
        return state;
      }
      return { ...state, status: "saving", error: null, fieldError: null };
    case "save_failed":
      if (state.artifactKey === null) {
        return state;
      }
      return { ...state, status: "idle", error: action.error, fieldError: action.fieldError };
    case "save_succeeded":
      if (
        state.artifactKey !== action.artifactKey ||
        state.draft !== action.draft ||
        state.status !== "saving"
      ) {
        return state;
      }
      return CLOSED_ARTIFACT_EDITOR;
    case "discard":
      return CLOSED_ARTIFACT_EDITOR;
    default:
      return state;
  }
}

export function isArtifactEditorOpen(state: ArtifactEditorState, artifactKey: string): boolean {
  return state.artifactKey !== null && state.artifactKey === artifactKey;
}

export interface DisplayedCopyTarget {
  markdown: string;
  fromDraft: boolean;
}

/**
 * Selects the exact Markdown Copy Markdown should write: the unsaved editor
 * draft while editing the displayed Artifact, otherwise the displayed
 * Revision's stored Artifact Markdown.
 */
export function resolveDisplayedCopyMarkdown(
  artifact: Pick<ArtifactSnapshot, "key" | "markdown">,
  editor: ArtifactEditorState,
  isEditing: boolean,
): DisplayedCopyTarget {
  if (isEditing && editor.artifactKey === artifact.key) {
    return { markdown: editor.draft, fromDraft: true };
  }
  return { markdown: artifact.markdown, fromDraft: false };
}

export function copyConfirmationMessage(
  artifactTitle: string,
  revisionNumber: number,
  fromDraft: boolean,
): string {
  return fromDraft
    ? `Copied Markdown for “${artifactTitle}” (unsaved draft for Revision ${revisionNumber}).`
    : `Copied Markdown for “${artifactTitle}” (Revision ${revisionNumber}).`;
}

/** Unsaved changes exist when an open draft differs from the displayed Revision. */
export function isArtifactEditorDirty(
  state: ArtifactEditorState,
  displayedMarkdown: string,
): boolean {
  return state.artifactKey !== null && state.draft !== displayedMarkdown;
}

export interface PendingGuardedAction {
  description: string;
  run(): void;
}

export type GuardDecision =
  | { kind: "proceed" }
  | { kind: "confirm"; pending: PendingGuardedAction }
  | { kind: "paused" };

/**
 * Decides what a guard-protected action should do. Clean editors let the
 * action run now; dirty editors park it behind the discard confirmation; while
 * a confirmation is already open any further request is paused.
 */
export function guardDiscard(
  dirty: boolean,
  pending: PendingGuardedAction | null,
  action: () => void,
  description: string,
): GuardDecision {
  if (!dirty) {
    return { kind: "proceed" };
  }
  if (pending) {
    return { kind: "paused" };
  }
  return { kind: "confirm", pending: { description, run: action } };
}

/** Returns the parked action only when the architect confirms discarding. */
export function resolvePendingDiscard(
  pending: PendingGuardedAction | null,
  decision: "discard" | "cancel",
): (() => void) | null {
  if (decision !== "discard" || pending === null) {
    return null;
  }
  return pending.run;
}

export interface SaveErrorMapping {
  error: string | null;
  fieldError: string | null;
}

/** Maps a failed Artifact save to inline field and general error messages. */
export function mapArtifactSaveError(error: unknown): SaveErrorMapping {
  if (error instanceof ApiClientError) {
    if (error.status === 400 && error.fields) {
      const fieldError = error.fields.markdown ?? null;
      const otherDetails = Object.entries(error.fields)
        .filter(([key]) => key !== "markdown")
        .map(([key, message]) => `${key}: ${message}`);
      if (fieldError !== null || otherDetails.length > 0) {
        return {
          fieldError,
          error:
            otherDetails.length > 0 ? `${error.message} ${otherDetails.join(" ")}` : null,
        };
      }
    }
    return { error: error.message, fieldError: null };
  }
  return {
    error:
      "Could not save the Artifact edit. Check that the local server is running and try again.",
    fieldError: null,
  };
}
