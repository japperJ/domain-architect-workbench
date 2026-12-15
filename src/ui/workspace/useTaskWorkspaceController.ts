"use client";

import { useEffect, useRef, useState } from "react";

import type { RevisionDetail, RevisionSummary, TaskDetail } from "@/domain/types";
import { ApiClientError, apiFetch } from "../api";
import { useNotice } from "../NoticeProvider";
import {
  describeRevisionViewError,
  type RevisionViewErrorState,
} from "../revisionViewError";
import {
  selectedKeyForLatestRevision,
  selectedKeyForRevision,
  type CopyNotice,
  type SavedArtifactNotice,
  type WorkspaceState,
  type WorkspaceView,
} from "./revisionState";

export type RevisionViewOutcome = "latest" | "earlier" | "error";

export interface TaskWorkspaceControllerOptions {
  /** Discards any open editor draft when a Revision transition replaces the display. */
  onDiscardEditor?: () => void;
}

/**
 * Owns Task Workspace data loading, selection, view state, notices, and the
 * centralized transitions for applying a new latest Revision or viewing an
 * earlier Revision.
 */
export function useTaskWorkspaceController(
  taskId: string,
  options: TaskWorkspaceControllerOptions = {},
) {
  const { announce } = useNotice();
  const onDiscardEditorRef = useRef(options.onDiscardEditor);
  useEffect(() => {
    onDiscardEditorRef.current = options.onDiscardEditor;
  }, [options.onDiscardEditor]);

  const [state, setState] = useState<WorkspaceState>({ status: "loading" });
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [view, setView] = useState<WorkspaceView>("output-pack");
  const [savedNotice, setSavedNotice] = useState<SavedArtifactNotice | null>(null);
  const [copyNotice, setCopyNotice] = useState<CopyNotice | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [earlierRevision, setEarlierRevision] = useState<RevisionDetail | null>(null);
  const [revisionViewError, setRevisionViewError] = useState<RevisionViewErrorState | null>(null);
  const [loadingRevisionNumber, setLoadingRevisionNumber] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const detail = await apiFetch<TaskDetail>(`/api/tasks/${encodeURIComponent(taskId)}`);
        if (cancelled) {
          return;
        }
        setSelectedKey((current) => selectedKeyForLatestRevision(current, detail));
        setState({ status: "ready", detail });
      } catch (error) {
        if (cancelled) {
          return;
        }
        if (error instanceof ApiClientError && error.status === 404) {
          setState({ status: "not-found" });
          return;
        }
        setState({
          status: "error",
          message:
            error instanceof ApiClientError
              ? error.message
              : "Could not load this Task. Check that the local server is running and try again.",
        });
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [taskId, refreshKey]);

  function retryLoad() {
    setState({ status: "loading" });
    setRefreshKey((current) => current + 1);
  }

  function clearExportFeedback() {
    setExportNotice(null);
    setExportError(null);
  }

  function clearArtifactNotices() {
    setSavedNotice(null);
    setCopyNotice(null);
  }

  function clearCopyNotice() {
    setCopyNotice(null);
  }

  function clearSavedNotice() {
    setSavedNotice(null);
  }

  function recordCopyNotice(notice: CopyNotice | null) {
    setCopyNotice(notice);
  }

  function recordSavedNotice(notice: SavedArtifactNotice | null) {
    setSavedNotice(notice);
  }

  function recordExportSuccess(message: string) {
    setExportError(null);
    setExportNotice(message);
  }

  function recordExportFailure(message: string) {
    setExportNotice(null);
    setExportError(message);
  }

  function applyTierUpdate(updated: TaskDetail) {
    setState({ status: "ready", detail: updated });
    clearExportFeedback();
  }

  function applySavedEdit(updated: TaskDetail, artifactKey: string) {
    setState({ status: "ready", detail: updated });
    setCopyNotice(null);
    setExportNotice(null);
    setExportError(null);
    setSavedNotice({ artifactKey, revisionNumber: updated.latestRevisionNumber });
  }

  function applyLatestRevision(updated: TaskDetail, announceMessage?: string) {
    onDiscardEditorRef.current?.();
    setState({ status: "ready", detail: updated });
    setEarlierRevision(null);
    setSavedNotice(null);
    setCopyNotice(null);
    setExportNotice(null);
    setExportError(null);
    setRevisionViewError(null);
    setNavigatorOpen(false);
    setSelectedKey((current) => selectedKeyForLatestRevision(current, updated));
    if (announceMessage) {
      announce(announceMessage);
    }
  }

  function showLatestRevision(latestRevision: RevisionDetail) {
    onDiscardEditorRef.current?.();
    setEarlierRevision(null);
    setSelectedKey((current) => selectedKeyForRevision(current, latestRevision));
    setView("output-pack");
    setSavedNotice(null);
    setCopyNotice(null);
    setNavigatorOpen(false);
  }

  function showEarlierRevision(fetched: RevisionDetail) {
    onDiscardEditorRef.current?.();
    setEarlierRevision(fetched);
    setSelectedKey((current) => selectedKeyForRevision(current, fetched));
    setView("output-pack");
    setSavedNotice(null);
    setCopyNotice(null);
    setNavigatorOpen(false);
    announce(`Viewing Revision ${fetched.number} read-only.`);
  }

  async function loadRevisionForViewing(
    revision: RevisionSummary,
    latestRevision: RevisionDetail,
  ): Promise<RevisionViewOutcome> {
    setRevisionViewError(null);
    if (revision.number === latestRevision.number) {
      showLatestRevision(latestRevision);
      return "latest";
    }

    setLoadingRevisionNumber(revision.number);
    try {
      const fetched = await apiFetch<RevisionDetail>(
        `/api/tasks/${encodeURIComponent(taskId)}/revisions/${revision.number}`,
      );
      showEarlierRevision(fetched);
      return "earlier";
    } catch (error) {
      // The Revisions panel shows this error in a role="alert" callout, which
      // is the single announcement; do not duplicate it in the live region.
      setRevisionViewError(describeRevisionViewError(error, revision.number));
      return "error";
    } finally {
      setLoadingRevisionNumber(null);
    }
  }

  function backToCurrentRevision(latestRevision: RevisionDetail) {
    onDiscardEditorRef.current?.();
    setEarlierRevision(null);
    setSelectedKey((current) => selectedKeyForRevision(current, latestRevision));
    setSavedNotice(null);
    setCopyNotice(null);
    announce(`Returned to the current Revision (Revision ${latestRevision.number}).`);
  }

  return {
    state,
    setState,
    retryLoad,
    selectedKey,
    setSelectedKey,
    navigatorOpen,
    setNavigatorOpen,
    view,
    setView,
    savedNotice,
    copyNotice,
    exportNotice,
    exportError,
    earlierRevision,
    revisionViewError,
    loadingRevisionNumber,
    clearExportFeedback,
    clearArtifactNotices,
    clearCopyNotice,
    clearSavedNotice,
    recordCopyNotice,
    recordSavedNotice,
    recordExportSuccess,
    recordExportFailure,
    applyTierUpdate,
    applySavedEdit,
    applyLatestRevision,
    loadRevisionForViewing,
    backToCurrentRevision,
  };
}
