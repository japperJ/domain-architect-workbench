"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";

import { tierLabel } from "@/domain/tier";
import {
  ARTIFACT_GROUPS,
  artifactGroupLabel,
  type ArtifactSnapshot,
  type RevisionDetail,
  type RevisionSummary,
  type TaskDetail,
} from "@/domain/types";
import { ApiClientError, apiFetch } from "./api";
import { ArtifactPreview } from "./ArtifactPreview";
import {
  CLOSED_ARTIFACT_EDITOR,
  artifactEditorReducer,
  guardDiscard,
  isArtifactEditorDirty,
  isArtifactEditorOpen,
  mapArtifactSaveError,
  resolvePendingDiscard,
  type PendingGuardedAction,
} from "./artifactEditing";
import { Button, buttonClasses } from "./Button";
import { Callout } from "./Callout";
import { ChangeTierDialog } from "./ChangeTierDialog";
import { Dialog } from "./Dialog";
import { DiscardChangesDialog } from "./DiscardChangesDialog";
import { ExportMenu } from "./ExportMenu";
import { Field, controlClasses } from "./Field";
import { formatTimestamp, isAiFallbackOutcome, revisionSourceLabel } from "./format";
import { useNavigationGuard } from "./navigationGuard";
import { useNotice } from "./NoticeProvider";
import { RegenerateDialog } from "./RegenerateDialog";
import { RestoreRevisionDialog } from "./RestoreRevisionDialog";
import { RevisionsPanel } from "./RevisionsPanel";
import {
  describeRevisionViewError,
  type RevisionViewErrorState,
} from "./revisionViewError";
import { ErrorState, LoadingState } from "./states";
import { Tabs } from "./Tabs";
import { TaskOverview } from "./TaskOverview";
import { OverrideBadge, TierBadge } from "./TierBadge";
import { cn } from "./cn";

type WorkspaceView = "overview" | "output-pack" | "revisions";

const WORKSPACE_TABS = [
  { id: "overview", label: "Overview" },
  { id: "output-pack", label: "Output Pack" },
  { id: "revisions", label: "Revisions" },
] as const satisfies readonly { id: WorkspaceView; label: string }[];

type WorkspaceState =
  | { status: "loading" }
  | { status: "ready"; detail: TaskDetail }
  | { status: "not-found" }
  | { status: "error"; message: string };

interface SavedArtifactNotice {
  artifactKey: string;
  revisionNumber: number;
}

interface CopyNotice {
  artifactKey: string;
  revisionNumber: number;
  status: "copied" | "error";
  message: string;
}

function groupedArtifacts(artifacts: ArtifactSnapshot[]) {
  return ARTIFACT_GROUPS.map((group) => ({
    group: group.slug,
    label: group.label,
    artifacts: artifacts.filter((artifact) => artifact.group === group.slug),
  })).filter((group) => group.artifacts.length > 0);
}

function ArtifactNavigator({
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

function BackIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11.5 4.5 6 10l5.5 5.5" />
    </svg>
  );
}

function BackToDashboard({ onNavigate }: { onNavigate?: (proceed: () => void) => void }) {
  const router = useRouter();
  return (
    <Link
      href="/"
      onClick={(event) => {
        if (
          !onNavigate ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }
        event.preventDefault();
        onNavigate(() => router.push("/"));
      }}
      className="inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ink-muted transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus"
    >
      <BackIcon />
      Back to dashboard
    </Link>
  );
}

export function TaskWorkspace({ taskId }: { taskId: string }) {
  const { announce } = useNotice();
  const { setGuard } = useNavigationGuard();
  const [state, setState] = useState<WorkspaceState>({ status: "loading" });
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [view, setView] = useState<WorkspaceView>("output-pack");
  const [changeTierOpen, setChangeTierOpen] = useState(false);
  const [regenerateOpen, setRegenerateOpen] = useState(false);
  const [editor, dispatchEditor] = useReducer(artifactEditorReducer, CLOSED_ARTIFACT_EDITOR);
  const [pendingDiscard, setPendingDiscard] = useState<PendingGuardedAction | null>(null);
  const [savedNotice, setSavedNotice] = useState<SavedArtifactNotice | null>(null);
  const [copyNotice, setCopyNotice] = useState<CopyNotice | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [earlierRevision, setEarlierRevision] = useState<RevisionDetail | null>(null);
  const [revisionViewError, setRevisionViewError] = useState<RevisionViewErrorState | null>(null);
  const [loadingRevisionNumber, setLoadingRevisionNumber] = useState<number | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<RevisionSummary | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const readOnlyBannerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const detail = await apiFetch<TaskDetail>(`/api/tasks/${encodeURIComponent(taskId)}`);
        if (cancelled) {
          return;
        }
        setSelectedKey((current) => {
          if (
            current &&
            detail.latestRevision.artifacts.some((artifact) => artifact.key === current)
          ) {
            return current;
          }
          return detail.latestRevision.artifacts[0]?.key ?? null;
        });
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

  const selectedArtifact = useMemo(() => {
    if (state.status !== "ready") {
      return null;
    }
    const artifacts = earlierRevision
      ? earlierRevision.artifacts
      : state.detail.latestRevision.artifacts;
    return artifacts.find((artifact) => artifact.key === selectedKey) ?? artifacts[0] ?? null;
  }, [state, selectedKey, earlierRevision]);

  const editorDirty =
    state.status === "ready" &&
    earlierRevision === null &&
    selectedArtifact !== null &&
    isArtifactEditorDirty(editor, selectedArtifact.markdown);

  // Focus the Markdown editor whenever it opens so keyboard users can type
  // immediately after activating Edit.
  useEffect(() => {
    if (editor.artifactKey !== null) {
      textareaRef.current?.focus();
    }
  }, [editor.artifactKey]);

  // Browser-native page-leave guard: active only while the editor holds unsaved text.
  useEffect(() => {
    if (!editorDirty) {
      return;
    }
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [editorDirty]);

  // The header wordmark sits outside the workspace, so register the same
  // unsaved-edit guard with the shared navigation guard while the editor is dirty.
  useEffect(() => {
    if (!editorDirty) {
      setGuard(null);
      return;
    }
    setGuard((proceed) => {
      confirmDiscard(proceed, "leaving for the dashboard");
    });
    return () => setGuard(null);
    // confirmDiscard reads the latest editorDirty/pendingDiscard values from
    // this render; the dependencies below re-register whenever either changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorDirty, pendingDiscard, setGuard]);

  function retryLoad() {
    setState({ status: "loading" });
    setRefreshKey((current) => current + 1);
  }

  function handleTierUpdated(updated: TaskDetail) {
    setState({ status: "ready", detail: updated });
    setExportNotice(null);
    setExportError(null);
  }

  if (state.status === "loading") {
    return (
      <main className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <LoadingState label="Loading Task…" />
      </main>
    );
  }

  if (state.status === "not-found") {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="rounded-lg border border-rule bg-surface p-8 sm:p-12">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink-muted">
            Task Workspace
          </p>
          <h1 className="mt-3 font-serif text-3xl font-semibold text-ink">Task not found</h1>
          <p className="mt-3 max-w-lg text-[15px] leading-relaxed text-ink-muted">
            No Task exists for this address. It may have been opened from an outdated link.
          </p>
          <Link href="/" className={buttonClasses("primary", "md", "mt-6")}>
            Back to dashboard
          </Link>
        </div>
      </main>
    );
  }

  if (state.status === "error") {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="space-y-4">
          <ErrorState title="Could not load this Task" message={state.message} onRetry={retryLoad} />
          <BackToDashboard />
        </div>
      </main>
    );
  }

  const { detail } = state;
  const latestRevision = detail.latestRevision;
  const displayedRevision = earlierRevision ?? latestRevision;
  const displayedArtifacts = displayedRevision.artifacts;
  const displayedRevisionNumber = displayedRevision.number;
  const isViewingEarlier = earlierRevision !== null;
  const artifacts = displayedArtifacts;

  if (!selectedArtifact) {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <ErrorState
          title="Output Pack is empty"
          message="This Revision has no Artifacts to display."
        />
        <div className="mt-4">
          <BackToDashboard />
        </div>
      </main>
    );
  }

  const isEditing =
    !isViewingEarlier && isArtifactEditorOpen(editor, selectedArtifact.key);
  const positionLabel = String(selectedArtifact.position).padStart(2, "0");
  // Narrow once for closures declared below (TypeScript does not carry the
  // early-return narrowing of `selectedArtifact` into hoisted function bodies).
  const activeArtifact = selectedArtifact;

  /**
   * Reusable unsaved-change guard. Any action that would replace or hide the
   * editor (Artifact or view switches, dashboard navigation, Change tier,
   * Regeneration, Restore) must run through this: it proceeds immediately when
   * the editor is clean, otherwise opens the discard confirmation and runs the
   * action only if the architect confirms.
   */
  function confirmDiscard(action: () => void, description: string) {
    const decision = guardDiscard(editorDirty, pendingDiscard, action, description);
    if (decision.kind === "proceed") {
      action();
      return;
    }
    if (decision.kind === "confirm") {
      setPendingDiscard(decision.pending);
    }
  }

  function handleDiscardDecision(decision: "discard" | "cancel") {
    const run = resolvePendingDiscard(pendingDiscard, decision);
    setPendingDiscard(null);
    if (run) {
      dispatchEditor({ type: "discard" });
      setSavedNotice(null);
      setCopyNotice(null);
      run();
    }
  }

  function selectArtifact(key: string) {
    if (key === activeArtifact.key) {
      setNavigatorOpen(false);
      return;
    }
    const target = artifacts.find((artifact) => artifact.key === key);
    if (!target) {
      return;
    }
    // Close the mobile Artifact picker before stacking the discard confirmation.
    if (navigatorOpen && editorDirty) {
      setNavigatorOpen(false);
    }
    confirmDiscard(() => {
      setSelectedKey(key);
      setNavigatorOpen(false);
      dispatchEditor({ type: "discard" });
      setSavedNotice(null);
      setCopyNotice(null);
    }, `switching to “${target.title}”`);
  }

  function changeView(nextView: WorkspaceView) {
    if (nextView === view) {
      return;
    }
    const label = WORKSPACE_TABS.find((tab) => tab.id === nextView)?.label ?? nextView;
    confirmDiscard(() => {
      setView(nextView);
      setCopyNotice(null);
    }, `switching to the ${label} view`);
  }

  async function loadRevisionForViewing(revision: RevisionSummary) {
    setRevisionViewError(null);
    if (revision.number === latestRevision.number) {
      setEarlierRevision(null);
      setSelectedKey((current) =>
        latestRevision.artifacts.some((artifact) => artifact.key === current)
          ? current
          : (latestRevision.artifacts[0]?.key ?? null),
      );
      setView("output-pack");
      dispatchEditor({ type: "discard" });
      setSavedNotice(null);
      setCopyNotice(null);
      setNavigatorOpen(false);
      return;
    }

    setLoadingRevisionNumber(revision.number);
    try {
      const fetched = await apiFetch<RevisionDetail>(
        `/api/tasks/${encodeURIComponent(detail.id)}/revisions/${revision.number}`,
      );
      setEarlierRevision(fetched);
      setSelectedKey((current) =>
        fetched.artifacts.some((artifact) => artifact.key === current)
          ? current
          : (fetched.artifacts[0]?.key ?? null),
      );
      setView("output-pack");
      dispatchEditor({ type: "discard" });
      setSavedNotice(null);
      setCopyNotice(null);
      setNavigatorOpen(false);
      announce(`Viewing Revision ${fetched.number} read-only.`);
      // The View button disappears when the Output Pack opens the earlier
      // Revision; move focus to the read-only banner so keyboard users land on it.
      window.requestAnimationFrame(() => readOnlyBannerRef.current?.focus());
    } catch (error) {
      // The Revisions panel shows this error in a role="alert" callout, which
      // is the single announcement; do not duplicate it in the live region.
      setRevisionViewError(describeRevisionViewError(error, revision.number));
    } finally {
      setLoadingRevisionNumber(null);
    }
  }

  function viewRevision(revision: RevisionSummary) {
    confirmDiscard(
      () => {
        void loadRevisionForViewing(revision);
      },
      revision.number === latestRevision.number
        ? `viewing Revision ${revision.number}`
        : `viewing Revision ${revision.number} read-only`,
    );
  }

  function backToCurrent() {
    confirmDiscard(() => {
      setEarlierRevision(null);
      setSelectedKey((current) =>
        latestRevision.artifacts.some((artifact) => artifact.key === current)
          ? current
          : (latestRevision.artifacts[0]?.key ?? null),
      );
      dispatchEditor({ type: "discard" });
      setSavedNotice(null);
      setCopyNotice(null);
      // The Back to current button unmounts with the read-only banner; land focus
      // on the Edit toggle of the restored current Output Pack.
      window.requestAnimationFrame(() => editButtonRef.current?.focus());
      announce(`Returned to the current Revision (Revision ${latestRevision.number}).`);
    }, "returning to the current Revision");
  }

  async function copyDisplayedMarkdown() {
    const artifact = activeArtifact;
    const revisionNumber = displayedRevisionNumber;
    try {
      if (
        typeof navigator === "undefined" ||
        typeof navigator.clipboard?.writeText !== "function"
      ) {
        throw new Error("The Clipboard API is unavailable.");
      }
      await navigator.clipboard.writeText(artifact.markdown);
      const message = `Copied Markdown for “${artifact.title}” (Revision ${revisionNumber}).`;
      setCopyNotice({
        artifactKey: artifact.key,
        revisionNumber,
        status: "copied",
        message,
      });
      // The global live region is the single announcement; the visible
      // confirmation below is a non-live echo so screen readers hear it once.
      announce(message);
    } catch {
      // The visible role="alert" callout is the single announcement for failures.
      const message = `Could not copy Markdown for “${artifact.title}”. Select the Artifact text and copy it manually, or allow clipboard access in your browser.`;
      setCopyNotice({
        artifactKey: artifact.key,
        revisionNumber,
        status: "error",
        message,
      });
    }
  }

  function requestRestore(revision: RevisionSummary) {
    if (revision.number === detail.latestRevisionNumber) {
      return;
    }
    confirmDiscard(() => {
      setRestoreTarget(revision);
    }, `restoring Revision ${revision.number}`);
  }

  function requestRegenerate() {
    confirmDiscard(() => {
      setRestoreTarget(null);
      setRegenerateOpen(true);
    }, "opening the Regenerate dialog");
  }

  function handleRegenerated(updated: TaskDetail) {
    setState({ status: "ready", detail: updated });
    setEarlierRevision(null);
    setSavedNotice(null);
    setCopyNotice(null);
    setExportNotice(null);
    setExportError(null);
    setRestoreTarget(null);
    setRegenerateOpen(false);
    setRevisionViewError(null);
    setNavigatorOpen(false);
    dispatchEditor({ type: "discard" });
    setSelectedKey((current) =>
      updated.latestRevision.artifacts.some((artifact) => artifact.key === current)
        ? current
        : (updated.latestRevision.artifacts[0]?.key ?? null),
    );
    announce(
      `Output Pack regenerated as Revision ${updated.latestRevisionNumber} for ${tierLabel(updated.effectiveTier)}.`,
    );
  }

  function handleRestored(updated: TaskDetail, sourceRevisionNumber: number) {
    setState({ status: "ready", detail: updated });
    setEarlierRevision(null);
    setSavedNotice(null);
    setCopyNotice(null);
    setExportNotice(null);
    setExportError(null);
    setRestoreTarget(null);
    setRevisionViewError(null);
    dispatchEditor({ type: "discard" });
    setSelectedKey((current) =>
      updated.latestRevision.artifacts.some((artifact) => artifact.key === current)
        ? current
        : (updated.latestRevision.artifacts[0]?.key ?? null),
    );
    announce(
      `Revision ${sourceRevisionNumber} restored as Revision ${updated.latestRevisionNumber}.`,
    );
  }

  function toggleEditor() {
    if (isViewingEarlier || editor.status === "saving") {
      return;
    }
    if (isEditing) {
      confirmDiscard(() => {
        dispatchEditor({ type: "discard" });
        setSavedNotice(null);
        setCopyNotice(null);
      }, "closing the editor");
      return;
    }
    setSavedNotice(null);
    setCopyNotice(null);
    dispatchEditor({
      type: "open",
      artifactKey: activeArtifact.key,
      markdown: activeArtifact.markdown,
    });
  }

  function discardEditor() {
    if (editor.status === "saving") {
      return;
    }
    dispatchEditor({ type: "discard" });
    setSavedNotice(null);
    // The Discard button disappears with the editor, so return focus to Edit.
    editButtonRef.current?.focus();
    announce(
      editorDirty
        ? `Discarded unsaved changes. Showing Revision ${latestRevision.number} content.`
        : `Editor closed. Showing Revision ${latestRevision.number} content.`,
    );
  }

  async function saveEditor() {
    if (editor.status === "saving" || editor.artifactKey !== activeArtifact.key) {
      return;
    }
    const artifactKey = activeArtifact.key;
    const draft = editor.draft;
    dispatchEditor({ type: "save_started" });

    try {
      const updated = await apiFetch<TaskDetail>(
        `/api/tasks/${encodeURIComponent(detail.id)}/artifacts/${encodeURIComponent(artifactKey)}/edit`,
        {
          method: "POST",
          body: JSON.stringify({ markdown: draft }),
        },
      );
      dispatchEditor({ type: "save_succeeded", artifactKey, draft });
      setState({ status: "ready", detail: updated });
      setCopyNotice(null);
      setExportNotice(null);
      setExportError(null);
      setSavedNotice({ artifactKey, revisionNumber: updated.latestRevisionNumber });
      // Save closes the editor and removes the Save button; return focus to Edit
      // once the re-render has re-enabled it. The global live region is the
      // single announcement for the saved state.
      window.requestAnimationFrame(() => editButtonRef.current?.focus());
      announce(`Artifact edit saved as Revision ${updated.latestRevisionNumber}.`);
    } catch (error) {
      // Inline errors (role="alert" callout or the described Markdown field)
      // are the single announcements for a failed save.
      const mapped = mapArtifactSaveError(error);
      dispatchEditor({ type: "save_failed", error: mapped.error, fieldError: mapped.fieldError });
      if (mapped.fieldError) {
        textareaRef.current?.focus();
      } else {
        // Keep keyboard users on the re-enabled Save button so they can retry.
        window.requestAnimationFrame(() => saveButtonRef.current?.focus());
      }
    }
  }

  const savedNoticeVisible =
    !isViewingEarlier &&
    !isEditing &&
    savedNotice !== null &&
    savedNotice.artifactKey === selectedArtifact.key;

  const visibleCopyNotice =
    !isEditing &&
    copyNotice !== null &&
    copyNotice.artifactKey === activeArtifact.key &&
    copyNotice.revisionNumber === displayedRevisionNumber
      ? copyNotice
      : null;

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mb-6 space-y-5">
        <BackToDashboard
          onNavigate={(proceed) => confirmDiscard(proceed, "leaving for the dashboard")}
        />
        <div className="border-b border-rule pb-6">
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
            <div className="min-w-0">
              <p className="font-mono text-[11px] font-medium uppercase tracking-[0.2em] text-primary">
                Task Workspace
              </p>
              <h1 className="mt-2 max-w-4xl font-serif text-3xl font-semibold leading-tight tracking-tight text-ink sm:text-4xl">
                {detail.title}
              </h1>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <ExportMenu
                detail={detail}
                disabled={editor.status === "saving"}
                onExported={(message) => {
                  setExportError(null);
                  setExportNotice(message);
                }}
                onExportFailed={(message) => {
                  setExportNotice(null);
                  setExportError(message);
                }}
              />
              <Button
                variant="primary"
                onClick={requestRegenerate}
                aria-haspopup="dialog"
                disabled={editor.status === "saving"}
              >
                Regenerate
              </Button>
            </div>
          </div>
          <div
            role="group"
            aria-label="Task status"
            className="mt-4 flex flex-wrap items-center gap-2"
          >
            <TierBadge tier={detail.effectiveTier} />
            {detail.tierOverride ? <OverrideBadge /> : null}
            <span className="inline-flex items-center rounded-full border border-rule bg-surface px-2.5 py-0.5 font-mono text-[11px] text-ink-muted">
              Revision {latestRevision.number} · {revisionSourceLabel(latestRevision.source)}
            </span>
            <span className="inline-flex items-center rounded-full border border-rule bg-surface px-2.5 py-0.5 font-mono text-[11px] text-ink-muted">
              Pack Tier: {tierLabel(latestRevision.packTier)}
            </span>
          </div>
          {exportNotice ? (
            <p
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className="mt-3 inline-flex max-w-full items-center gap-2 rounded-md border border-success/40 bg-success-surface px-3 py-2 text-sm leading-relaxed text-success"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                className="h-3.5 w-3.5 shrink-0"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m4.5 10.5 3.5 3.5 7.5-8" />
              </svg>
              <span>{exportNotice}</span>
            </p>
          ) : null}
          {exportError ? (
            <Callout tone="error" role="alert" className="mt-3">
              {exportError}
            </Callout>
          ) : null}
        </div>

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

        {earlierRevision === null && isAiFallbackOutcome(latestRevision.aiTailoring.outcome) ? (
          <Callout tone="caution" role="status" ariaLabel="AI Tailoring fallback">
            <p className="font-semibold">
              {latestRevision.aiTailoring.outcome === "partial_fallback"
                ? "AI Tailoring fell back to deterministic content for some Artifacts"
                : "AI Tailoring fell back to deterministic content for all Artifacts"}
            </p>
            <p className="mt-1">
              Revision {latestRevision.number} requested AI Tailoring with model{" "}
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

        <Tabs<WorkspaceView>
          items={WORKSPACE_TABS}
          value={view}
          onChange={changeView}
          ariaLabel="Task Workspace views"
          idPrefix="workspace"
        />
      </div>

      {view === "overview" ? (
        <div
          role="tabpanel"
          id="workspace-panel-overview"
          aria-labelledby="workspace-tab-overview"
        >
          <TaskOverview
            detail={detail}
            onChangeTier={() =>
              confirmDiscard(() => setChangeTierOpen(true), "opening the Change tier dialog")
            }
          />
        </div>
      ) : view === "revisions" ? (
        <div
          role="tabpanel"
          id="workspace-panel-revisions"
          aria-labelledby="workspace-tab-revisions"
        >
          <RevisionsPanel
            detail={detail}
            onView={viewRevision}
            onRestore={requestRestore}
            loadingRevisionNumber={loadingRevisionNumber}
            error={revisionViewError}
            onRetryView={(revisionNumber) => {
              const revision = detail.revisions.find(
                (entry) => entry.number === revisionNumber,
              );
              if (revision) {
                void loadRevisionForViewing(revision);
              }
            }}
          />
        </div>
      ) : (
      <div
        role="tabpanel"
        id="workspace-panel-output-pack"
        aria-labelledby="workspace-tab-output-pack"
        className="grid gap-6 lg:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[18rem_minmax(0,1fr)]"
      >
        <aside className="hidden lg:block">
          <div className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto rounded-lg border border-rule bg-surface p-4 shadow-[0_1px_0_var(--rule)]">
            <div className="mb-4 flex items-baseline justify-between gap-3 border-b border-rule pb-3">
              <div>
                <h2 className="font-serif text-lg font-semibold text-ink">Output Pack</h2>
                <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                  Revision {displayedRevisionNumber} ·{" "}
                  {isViewingEarlier ? "Read-only" : "Current"}
                </p>
              </div>
              <span className="font-mono text-[11px] text-ink-muted">
                {artifacts.length} {artifacts.length === 1 ? "Artifact" : "Artifacts"}
              </span>
            </div>
            <ArtifactNavigator
              artifacts={artifacts}
              selectedKey={selectedArtifact.key}
              onSelect={selectArtifact}
            />
          </div>
        </aside>

        <div className="min-w-0 space-y-4">
          <div className="lg:hidden">
            <Button
              variant="secondary"
              className="w-full justify-between px-3 py-2"
              aria-haspopup="dialog"
              onClick={() => setNavigatorOpen(true)}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span aria-hidden="true" className="font-mono text-[11px] text-ink-muted">
                  {positionLabel}
                </span>
                <span className="truncate font-serif text-[15px] font-medium text-ink">
                  {selectedArtifact.title}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted">
                Artifacts
                <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m5 7.5 5 5 5-5" />
                </svg>
              </span>
            </Button>
          </div>

          {isViewingEarlier && earlierRevision ? (
            <section
              ref={readOnlyBannerRef}
              tabIndex={-1}
              aria-label="Read-only Revision"
              className="flex flex-col gap-3 rounded-md border border-caution-rule bg-caution-surface px-4 py-3 text-sm leading-relaxed text-caution focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="font-semibold">
                  Read-only · Viewing Revision {earlierRevision.number}
                </p>
                <p className="mt-0.5">
                  Source: {revisionSourceLabel(earlierRevision.source)} ·{" "}
                  <time dateTime={earlierRevision.createdAt}>
                    {formatTimestamp(earlierRevision.createdAt)}
                  </time>{" "}
                  · Pack Tier: {tierLabel(earlierRevision.packTier)}. Earlier Revisions cannot be
                  edited. Restore creates a new Revision and keeps this one intact.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => requestRestore(earlierRevision)}
                >
                  Restore
                </Button>
                <Button variant="secondary" size="sm" onClick={backToCurrent}>
                  Back to current
                </Button>
              </div>
            </section>
          ) : null}

          <section
            aria-label={`Artifact: ${selectedArtifact.title}`}
            className="min-w-0 rounded-lg border border-rule bg-surface shadow-[0_1px_0_var(--rule)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-rule bg-surface-muted/50 px-5 py-3 sm:px-8 lg:px-10">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 font-mono text-[11px] text-ink-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span>Position</span>
                  <span className="rounded bg-surface px-1.5 py-0.5 text-ink ring-1 ring-rule">
                    {positionLabel}
                  </span>
                </span>
                <span aria-hidden="true" className="text-rule-strong">
                  /
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span>Group</span>
                  <span className="rounded bg-surface px-1.5 py-0.5 text-ink ring-1 ring-rule">
                    {artifactGroupLabel(selectedArtifact.group)}
                  </span>
                </span>
                <span aria-hidden="true" className="text-rule-strong">
                  /
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span>Key</span>
                  <code className="rounded bg-surface px-1.5 py-0.5 text-ink ring-1 ring-rule">
                    {selectedArtifact.key}
                  </code>
                </span>
              </div>
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">
                Markdown · Revision {displayedRevisionNumber}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-rule px-5 py-2.5 sm:px-8 lg:px-10">
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">
                {isViewingEarlier
                  ? `Viewing Revision ${displayedRevisionNumber} · Read-only`
                  : isEditing
                    ? editorDirty
                      ? "Editing · Unsaved changes"
                      : "Editing · No unsaved changes"
                    : `Viewing Revision ${displayedRevisionNumber}`}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  ref={editButtonRef}
                  variant="secondary"
                  size="sm"
                  aria-pressed={isEditing}
                  onClick={toggleEditor}
                  disabled={isViewingEarlier || editor.status === "saving"}
                  title={
                    isViewingEarlier
                      ? "Editing is unavailable while viewing an earlier Revision."
                      : undefined
                  }
                >
                  Edit
                </Button>
                {isEditing ? (
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={discardEditor}
                      disabled={editor.status === "saving"}
                    >
                      Discard
                    </Button>
                    <Button
                      ref={saveButtonRef}
                      variant="primary"
                      size="sm"
                      onClick={() => void saveEditor()}
                      disabled={editor.status === "saving"}
                      aria-busy={editor.status === "saving" || undefined}
                    >
                      {editor.status === "saving" ? (
                        <>
                          <span
                            aria-hidden="true"
                            className="draft-spinner h-3.5 w-3.5 rounded-full border-2 border-primary-ink/40 border-t-primary-ink"
                          />
                          Saving…
                        </>
                      ) : (
                        "Save changes"
                      )}
                    </Button>
                  </>
                ) : null}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void copyDisplayedMarkdown()}
                  disabled={editor.status === "saving"}
                >
                  Copy Markdown
                </Button>
              </div>
            </div>

            <div className="px-5 py-6 sm:px-8 sm:py-8 lg:px-10 lg:py-10">
              {visibleCopyNotice ? (
                visibleCopyNotice.status === "copied" ? (
                  <p
                    role="note"
                    className="mb-6 rounded-md border border-success/40 bg-success-surface px-4 py-3 text-sm leading-relaxed text-success"
                  >
                    {visibleCopyNotice.message}
                  </p>
                ) : (
                  <Callout tone="error" role="alert" className="mb-6">
                    {visibleCopyNotice.message}
                  </Callout>
                )
              ) : null}

              {savedNoticeVisible ? (
                <Callout tone="success" role="note" className="mb-6">
                  Artifact saved as{" "}
                  <strong className="font-semibold">Revision {savedNotice.revisionNumber}</strong>.
                  The Output Pack now shows the saved content.
                </Callout>
              ) : null}

              {isEditing ? (
                <div className="space-y-5">
                  {editor.error ? (
                    <Callout tone="error" role="alert">
                      {editor.error}
                    </Callout>
                  ) : null}
                  <div className="grid items-start gap-5 min-[700px]:grid-cols-2">
                    <Field
                      id="artifact-markdown-editor"
                      label="Markdown"
                      hint="Edit the Artifact Markdown. The preview updates live; saving creates a new Revision."
                      error={editor.fieldError ?? undefined}
                      className="min-w-0"
                    >
                      {(control) => (
                        <textarea
                          {...control}
                          ref={textareaRef}
                          value={editor.draft}
                          readOnly={editor.status === "saving"}
                          onChange={(event) =>
                            dispatchEditor({ type: "change", draft: event.target.value })
                          }
                          rows={20}
                          spellCheck={false}
                          className={controlClasses(
                            Boolean(editor.fieldError),
                            "min-h-[24rem] resize-y font-mono text-[13px] leading-relaxed",
                          )}
                        />
                      )}
                    </Field>
                    <section
                      aria-label="Live preview"
                      className="min-w-0 rounded-md border border-rule bg-surface-muted/30 px-4 py-4 sm:px-5"
                    >
                      <p className="mb-3 border-b border-rule pb-2 font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">
                        Live preview
                      </p>
                      {editor.draft.trim().length > 0 ? (
                        <ArtifactPreview markdown={editor.draft} />
                      ) : (
                        <p className="text-sm italic text-ink-muted">Nothing to preview yet.</p>
                      )}
                    </section>
                  </div>
                </div>
              ) : (
                <ArtifactPreview markdown={selectedArtifact.markdown} />
              )}
            </div>
          </section>
        </div>
      </div>
      )}

      {changeTierOpen ? (
        <ChangeTierDialog
          detail={detail}
          onClose={() => setChangeTierOpen(false)}
          onUpdated={handleTierUpdated}
        />
      ) : null}

      {regenerateOpen ? (
        <RegenerateDialog
          detail={detail}
          onClose={() => setRegenerateOpen(false)}
          onRegenerated={handleRegenerated}
        />
      ) : null}

      {restoreTarget ? (
        <RestoreRevisionDialog
          detail={detail}
          revision={restoreTarget}
          onClose={() => setRestoreTarget(null)}
          onRestored={handleRestored}
        />
      ) : null}

      <Dialog
        open={navigatorOpen}
        onClose={() => setNavigatorOpen(false)}
        titleId="artifact-navigator-dialog-title"
        className="sm:max-w-md"
      >
        <div className="flex items-start justify-between gap-4 border-b border-rule px-5 py-4">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
              Output Pack · Revision {displayedRevisionNumber}
              {isViewingEarlier ? " · Read-only" : ""}
            </p>
            <h2 id="artifact-navigator-dialog-title" className="mt-1 font-serif text-xl font-semibold text-ink">
              Artifacts
            </h2>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setNavigatorOpen(false)}>
            Close
          </Button>
        </div>
        <div className="overflow-y-auto px-4 py-4">
          <ArtifactNavigator
            artifacts={artifacts}
            selectedKey={selectedArtifact.key}
            onSelect={selectArtifact}
          />
        </div>
      </Dialog>

      {pendingDiscard ? (
        <DiscardChangesDialog
          artifactTitle={selectedArtifact.title}
          actionDescription={pendingDiscard.description}
          onCancel={() => handleDiscardDecision("cancel")}
          onConfirm={() => handleDiscardDecision("discard")}
        />
      ) : null}
    </main>
  );
}
