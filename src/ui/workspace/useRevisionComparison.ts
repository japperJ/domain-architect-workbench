"use client";

import { useEffect, useRef, useState } from "react";

import {
  compareRevisions,
  type RevisionComparison,
} from "@/domain/revision-comparison";
import type { RevisionDetail, RevisionSummary, TaskDetail } from "@/domain/types";
import { apiFetch } from "../api";
import {
  describeRevisionComparisonError,
  initialComparisonPair,
  isValidComparisonPair,
  type RevisionComparisonErrorState,
  type RevisionPair,
} from "./revisionComparisonState";

interface ComparisonState {
  pair: RevisionPair | null;
  load:
    | { status: "idle" }
    | { status: "loading" }
    | {
        status: "ready";
        comparison: RevisionComparison;
        base: RevisionDetail;
        target: RevisionDetail;
      }
    | { status: "error"; error: RevisionComparisonErrorState };
}

const IDLE_STATE: ComparisonState = { pair: null, load: { status: "idle" } };

class ComparisonSnapshotError extends Error {
  readonly revisionNumber: number;
  readonly cause: unknown;

  constructor(revisionNumber: number, cause: unknown) {
    super(`Could not load Revision ${revisionNumber} for comparison.`);
    this.name = "ComparisonSnapshotError";
    this.revisionNumber = revisionNumber;
    this.cause = cause;
  }
}

/**
 * Owns the transient Revision Comparison mode inside the Revisions tab: the
 * selected base/target pair, on-demand reads of existing immutable Revision
 * snapshots, stale-response protection, and retry state. It never writes.
 */
export function useRevisionComparison(taskId: string, detail: TaskDetail | null) {
  const [state, setState] = useState<ComparisonState>(IDLE_STATE);
  const [retryKey, setRetryKey] = useState(0);
  const [openedFromRevision, setOpenedFromRevision] = useState<number | null>(null);
  const sequenceRef = useRef(0);
  const cacheRef = useRef<Map<number, RevisionDetail>>(new Map());
  const taskIdRef = useRef(taskId);
  const latestNumberRef = useRef<number | null>(null);

  useEffect(() => {
    if (taskIdRef.current === taskId) {
      return;
    }
    taskIdRef.current = taskId;
    cacheRef.current.clear();
    sequenceRef.current += 1;
    latestNumberRef.current = null;
    setState(IDLE_STATE);
    setOpenedFromRevision(null);
  }, [taskId]);

  useEffect(() => {
    if (!detail) {
      return;
    }
    cacheRef.current.set(detail.latestRevision.number, detail.latestRevision);
    if (
      latestNumberRef.current !== null &&
      latestNumberRef.current !== detail.latestRevisionNumber
    ) {
      // A new latest Revision makes any open comparison stale.
      sequenceRef.current += 1;
      setState(IDLE_STATE);
      setOpenedFromRevision(null);
    }
    latestNumberRef.current = detail.latestRevisionNumber;
  }, [detail]);

  useEffect(() => {
    const pair = state.pair;
    if (!pair || !detail || state.load.status !== "loading") {
      return;
    }

    const sequence = ++sequenceRef.current;
    const loadSnapshot = async (number: number): Promise<RevisionDetail> => {
      const cached = cacheRef.current.get(number);
      if (cached) {
        return cached;
      }
      if (number === detail.latestRevision.number) {
        cacheRef.current.set(number, detail.latestRevision);
        return detail.latestRevision;
      }
      try {
        const fetched = await apiFetch<RevisionDetail>(
          `/api/tasks/${encodeURIComponent(taskId)}/revisions/${number}`,
        );
        cacheRef.current.set(number, fetched);
        return fetched;
      } catch (error) {
        throw new ComparisonSnapshotError(number, error);
      }
    };

    void Promise.all([loadSnapshot(pair.base), loadSnapshot(pair.target)])
      .then(([base, target]) => {
        if (sequenceRef.current !== sequence) {
          return;
        }
        setState((current) => {
          if (
            current.pair?.base !== pair.base ||
            current.pair.target !== pair.target
          ) {
            return current;
          }
          return {
            pair: current.pair,
            load: {
              status: "ready",
              comparison: compareRevisions(base, target),
              base,
              target,
            },
          };
        });
      })
      .catch((error: unknown) => {
        if (sequenceRef.current !== sequence) {
          return;
        }
        const failure =
          error instanceof ComparisonSnapshotError
            ? error
            : new ComparisonSnapshotError(pair.target, error);
        const mapped = describeRevisionComparisonError(failure.cause, failure.revisionNumber);
        setState((current) => {
          if (
            current.pair?.base !== pair.base ||
            current.pair.target !== pair.target
          ) {
            return current;
          }
          return { pair: current.pair, load: { status: "error", error: mapped } };
        });
      });

    return () => {
      if (sequenceRef.current === sequence) {
        sequenceRef.current += 1;
      }
    };
  }, [taskId, detail, state.pair, state.load.status, retryKey]);

  function changePair(nextPair: RevisionPair) {
    if (!detail || !isValidComparisonPair(nextPair, detail.revisions)) {
      return;
    }
    setState({ pair: nextPair, load: { status: "loading" } });
  }

  function openForRevision(revision: RevisionSummary) {
    if (!detail) {
      return;
    }
    const pair = initialComparisonPair(revision.number, detail.latestRevisionNumber);
    if (!pair || !isValidComparisonPair(pair, detail.revisions)) {
      return;
    }
    setOpenedFromRevision(revision.number);
    setState({ pair, load: { status: "loading" } });
  }

  function setBase(base: number) {
    if (!state.pair) {
      return;
    }
    changePair({ base, target: state.pair.target });
  }

  function setTarget(target: number) {
    if (!state.pair) {
      return;
    }
    changePair({ base: state.pair.base, target });
  }

  function showAllChanges() {
    if (!detail || detail.latestRevisionNumber < 2) {
      return;
    }
    changePair({ base: 1, target: detail.latestRevisionNumber });
  }

  function retry() {
    if (!state.pair || state.load.status !== "error" || !state.load.error.retryable) {
      return;
    }
    setState({ pair: state.pair, load: { status: "loading" } });
    setRetryKey((current) => current + 1);
  }

  function close() {
    sequenceRef.current += 1;
    setState(IDLE_STATE);
    setOpenedFromRevision(null);
  }

  return {
    pair: state.pair,
    status: state.load.status,
    comparison: state.load.status === "ready" ? state.load.comparison : null,
    baseRevision: state.load.status === "ready" ? state.load.base : null,
    targetRevision: state.load.status === "ready" ? state.load.target : null,
    error: state.load.status === "error" ? state.load.error : null,
    openedFromRevision,
    openForRevision,
    setBase,
    setTarget,
    showAllChanges,
    retry,
    close,
  };
}
