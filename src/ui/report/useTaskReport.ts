"use client";

import { useEffect, useState } from "react";

import type { TaskDetail } from "@/domain/types";
import { ApiClientError, apiFetch } from "../api";

export type TaskReportState =
  | { status: "loading" }
  | { status: "ready"; detail: TaskDetail; exportedAt: string }
  | { status: "not-found" }
  | { status: "error"; message: string };

/**
 * Loads one Task detail snapshot for the Task Report page. The snapshot is
 * taken once per load (and retry) and is never live-updated, and Export never
 * creates a Revision, Audit Trail event, or `updatedAt` change.
 */
export function useTaskReport(taskId: string) {
  const [state, setState] = useState<TaskReportState>({ status: "loading" });
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      // The Exported timestamp is captured when this report load starts and
      // stays fixed for the snapshot's page lifetime.
      const exportedAt = new Date().toISOString();
      try {
        const detail = await apiFetch<TaskDetail>(`/api/tasks/${encodeURIComponent(taskId)}`);
        if (cancelled) {
          return;
        }
        setState({ status: "ready", detail, exportedAt });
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
              : "Could not load this Task Report. Check that the local server is running and try again.",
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

  return { state, retryLoad };
}
