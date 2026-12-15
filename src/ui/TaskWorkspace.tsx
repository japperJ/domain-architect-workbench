"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { tierLabel } from "@/domain/tier";
import {
  ARTIFACT_GROUPS,
  artifactGroupLabel,
  type ArtifactSnapshot,
  type TaskDetail,
} from "@/domain/types";
import { ApiClientError, apiFetch } from "./api";
import { ArtifactPreview } from "./ArtifactPreview";
import { Button, buttonClasses } from "./Button";
import { Callout } from "./Callout";
import { ChangeTierDialog } from "./ChangeTierDialog";
import { Dialog } from "./Dialog";
import { revisionSourceLabel } from "./format";
import { ErrorState, LoadingState } from "./states";
import { Tabs } from "./Tabs";
import { TaskOverview } from "./TaskOverview";
import { OverrideBadge, TierBadge } from "./TierBadge";
import { cn } from "./cn";

type WorkspaceView = "overview" | "output-pack";

const WORKSPACE_TABS = [
  { id: "overview", label: "Overview" },
  { id: "output-pack", label: "Output Pack" },
] as const satisfies readonly { id: WorkspaceView; label: string }[];

type WorkspaceState =
  | { status: "loading" }
  | { status: "ready"; detail: TaskDetail }
  | { status: "not-found" }
  | { status: "error"; message: string };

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

function BackToDashboard() {
  return (
    <Link
      href="/"
      className="inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ink-muted transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus"
    >
      <BackIcon />
      Back to dashboard
    </Link>
  );
}

export function TaskWorkspace({ taskId }: { taskId: string }) {
  const [state, setState] = useState<WorkspaceState>({ status: "loading" });
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [view, setView] = useState<WorkspaceView>("output-pack");
  const [changeTierOpen, setChangeTierOpen] = useState(false);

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

  function retryLoad() {
    setState({ status: "loading" });
    setRefreshKey((current) => current + 1);
  }

  function handleTierUpdated(updated: TaskDetail) {
    setState({ status: "ready", detail: updated });
  }

  const selectedArtifact = useMemo(() => {
    if (state.status !== "ready") {
      return null;
    }
    const artifacts = state.detail.latestRevision.artifacts;
    return artifacts.find((artifact) => artifact.key === selectedKey) ?? artifacts[0] ?? null;
  }, [state, selectedKey]);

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
  const artifacts = detail.latestRevision.artifacts;
  const latestRevision = detail.latestRevision;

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

  const positionLabel = String(selectedArtifact.position).padStart(2, "0");

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mb-6 space-y-5">
        <BackToDashboard />
        <div className="border-b border-rule pb-6">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.2em] text-primary">
            Task Workspace
          </p>
          <h1 className="mt-2 max-w-4xl font-serif text-3xl font-semibold leading-tight tracking-tight text-ink sm:text-4xl">
            {detail.title}
          </h1>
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

        <Tabs<WorkspaceView>
          items={WORKSPACE_TABS}
          value={view}
          onChange={setView}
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
          <TaskOverview detail={detail} onChangeTier={() => setChangeTierOpen(true)} />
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
              <h2 className="font-serif text-lg font-semibold text-ink">Output Pack</h2>
              <span className="font-mono text-[11px] text-ink-muted">
                {artifacts.length} {artifacts.length === 1 ? "Artifact" : "Artifacts"}
              </span>
            </div>
            <ArtifactNavigator
              artifacts={artifacts}
              selectedKey={selectedArtifact.key}
              onSelect={setSelectedKey}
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
                Markdown · Revision {latestRevision.number}
              </span>
            </div>
            <div className="px-5 py-6 sm:px-8 sm:py-8 lg:px-10 lg:py-10">
              <ArtifactPreview markdown={selectedArtifact.markdown} />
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

      <Dialog
        open={navigatorOpen}
        onClose={() => setNavigatorOpen(false)}
        titleId="artifact-navigator-dialog-title"
        className="sm:max-w-md"
      >
        <div className="flex items-start justify-between gap-4 border-b border-rule px-5 py-4">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
              Output Pack · Revision {latestRevision.number}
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
            onSelect={(key) => {
              setSelectedKey(key);
              setNavigatorOpen(false);
            }}
          />
        </div>
      </Dialog>
    </main>
  );
}
