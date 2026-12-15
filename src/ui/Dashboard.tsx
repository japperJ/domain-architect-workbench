"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import type { SeedExampleSummary } from "@/domain/examples";
import type { TaskDetail, TaskSummary } from "@/domain/types";
import { ApiClientError, apiFetch } from "./api";
import { buttonClasses } from "./Button";
import { Callout } from "./Callout";
import { formatTimestamp } from "./format";
import { LoadExampleMenu } from "./LoadExampleMenu";
import { useNotice } from "./NoticeProvider";
import { ErrorState, LoadingState } from "./states";
import { OverrideBadge, TierBadge } from "./TierBadge";

type DashboardState =
  | { status: "loading" }
  | { status: "ready"; tasks: TaskSummary[]; examples: SeedExampleSummary[] }
  | { status: "error"; message: string };

function TaskList({ tasks }: { tasks: TaskSummary[] }) {
  return (
    <section aria-labelledby="task-list-heading">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="task-list-heading" className="font-serif text-xl font-semibold text-ink">
          Task list
        </h2>
        <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-muted">
          {tasks.length} {tasks.length === 1 ? "Task" : "Tasks"} · newest first
        </span>
      </div>
      <div className="overflow-hidden rounded-lg border border-rule bg-surface shadow-[0_1px_0_var(--rule)]">
        <div
          aria-hidden="true"
          className="hidden border-b border-rule bg-surface-muted/70 px-5 py-2.5 font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted md:grid md:grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)_minmax(0,0.85fr)_minmax(0,0.95fr)_minmax(0,1.25fr)] md:gap-4"
        >
          <span>Task</span>
          <span>Effective Tier</span>
          <span>Override</span>
          <span>Latest Revision</span>
          <span>Last updated</span>
        </div>
        <ul>
          {tasks.map((task) => (
            <li key={task.id} className="border-b border-rule last:border-b-0">
              <Link
                href={`/tasks/${task.id}`}
                className="group grid grid-cols-2 gap-x-4 gap-y-3 px-5 py-4 transition-colors hover:bg-surface-muted/60 focus-visible:bg-surface-muted/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus md:grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)_minmax(0,0.85fr)_minmax(0,0.95fr)_minmax(0,1.25fr)] md:items-center md:gap-4"
              >
                <span className="col-span-2 font-serif text-lg font-medium leading-snug text-ink transition-colors group-hover:text-primary md:col-span-1">
                  {task.title}
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted md:sr-only">
                    Effective Tier
                  </span>
                  <TierBadge tier={task.effectiveTier} />
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted md:sr-only">
                    Override
                  </span>
                  {task.hasOverride ? (
                    <OverrideBadge />
                  ) : (
                    <span className="text-sm text-ink-muted">None</span>
                  )}
                </span>
                <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1 font-mono text-sm text-ink">
                  <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted md:sr-only">
                    Latest Revision
                  </span>
                  Revision {task.latestRevisionNumber}
                </span>
                <span className="col-span-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-ink-muted md:col-span-1">
                  <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted md:sr-only">
                    Last updated
                  </span>
                  <time dateTime={task.updatedAt}>{formatTimestamp(task.updatedAt)}</time>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function EmptyState() {
  return (
    <div className="relative overflow-hidden rounded-lg border border-dashed border-rule-strong bg-surface px-6 py-12 sm:px-10 sm:py-16">
      <div aria-hidden="true" className="pointer-events-none absolute right-6 top-6 hidden h-24 w-24 opacity-50 sm:block">
        <svg viewBox="0 0 96 96" fill="none" stroke="currentColor" className="h-full w-full text-rule-strong">
          <circle cx="48" cy="48" r="30" strokeWidth="1" strokeDasharray="3 4" />
          <path d="M48 8v80M8 48h80" strokeWidth="1" />
          <circle cx="48" cy="48" r="3" fill="currentColor" stroke="none" />
        </svg>
      </div>
      <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink-muted">
        Sheet 01 · No Tasks
      </p>
      <h2 className="mt-3 max-w-xl font-serif text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
        No Tasks on the desk yet
      </h2>
      <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-ink-muted">
        Load the Quick Change Seed Example to see how a right-sized Task becomes a complete
        Output Pack, ready to read in a Task Workspace.
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-3 font-mono text-xs text-ink-muted">
        <span aria-hidden="true" className="h-px w-10 bg-rule-strong" />
        <span>Use “New Task” to capture an incoming request, or “Load example” to begin</span>
      </div>
    </div>
  );
}

export function Dashboard() {
  const router = useRouter();
  const { announce } = useNotice();
  const [state, setState] = useState<DashboardState>({ status: "loading" });
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const [tasks, examples] = await Promise.all([
          apiFetch<TaskSummary[]>("/api/tasks"),
          apiFetch<SeedExampleSummary[]>("/api/examples"),
        ]);
        if (!cancelled) {
          setState({ status: "ready", tasks, examples });
        }
      } catch (error) {
        if (!cancelled) {
          setState({
            status: "error",
            message:
              error instanceof ApiClientError
                ? error.message
                : "Could not load Tasks. Check that the local server is running and try again.",
          });
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  function retryLoad() {
    setState({ status: "loading" });
    setRefreshKey((current) => current + 1);
  }

  async function handleLoadExample(key: string) {
    setLoadError(null);
    setLoadingKey(key);
    try {
      const detail = await apiFetch<TaskDetail>(`/api/examples/${encodeURIComponent(key)}/load`, {
        method: "POST",
      });
      router.push(`/tasks/${detail.id}`);
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : "Could not load the Seed Example. Try again.";
      setLoadingKey(null);
      setLoadError(message);
      announce(`Could not load the Seed Example: ${message}`);
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:px-8 lg:py-12">
      <div className="flex flex-col gap-6 border-b border-rule pb-8 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.2em] text-primary">
            Drafting desk
          </p>
          <h1 className="mt-2 font-serif text-4xl font-semibold tracking-tight text-ink sm:text-5xl">
            Tasks
          </h1>
          <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-ink-muted">
            Right-size an incoming Task and shape its Output Pack into a set of proportionate,
            reviewable Artifacts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:justify-end">
          <Link href="/tasks/new" className={buttonClasses("primary", "md")}>
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M10 4.5v11M4.5 10h11" />
            </svg>
            New Task
          </Link>
          <LoadExampleMenu
            examples={state.status === "ready" ? state.examples : []}
            loadingKey={loadingKey}
            onLoad={handleLoadExample}
            disabled={state.status !== "ready"}
          />
        </div>
      </div>

      <div className="mt-8 space-y-4">
        {loadError ? (
          <Callout tone="error" role="alert">
            {loadError}
          </Callout>
        ) : null}

        {state.status === "loading" ? <LoadingState label="Loading Tasks…" /> : null}

        {state.status === "error" ? (
          <ErrorState title="Could not load Tasks" message={state.message} onRetry={retryLoad} />
        ) : null}

        {state.status === "ready" && state.tasks.length === 0 ? <EmptyState /> : null}

        {state.status === "ready" && state.tasks.length > 0 ? <TaskList tasks={state.tasks} /> : null}
      </div>
    </main>
  );
}
