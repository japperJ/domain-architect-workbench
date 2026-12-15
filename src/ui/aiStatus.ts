"use client";

import { useEffect, useState } from "react";

import { apiFetch } from "./api";

/** Custom event fired after AI settings change so every pill/checkbox refetches. */
export const AI_STATUS_CHANGED_EVENT = "daw:ai-status-changed";

export function notifyAiStatusChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(AI_STATUS_CHANGED_EVENT));
  }
}

export interface AiStatusResponse {
  available: boolean;
  model: string | null;
}

export interface NormalizedAiStatus {
  available: boolean;
  model: string | null;
}

export type AiStatusState =
  | { status: "loading" }
  | { status: "ready"; available: boolean; model: string | null };

/**
 * Normalizes the AI status response consistently for every client consumer: AI
 * is available only when the server reports available and a usable model name.
 */
export function normalizeAiStatus(response: unknown): NormalizedAiStatus {
  const record =
    typeof response === "object" && response !== null && !Array.isArray(response)
      ? (response as Record<string, unknown>)
      : null;
  const rawModel = record?.model;
  const model =
    typeof rawModel === "string" && rawModel.trim().length > 0 ? rawModel : null;
  const available = record?.available === true && model !== null;
  return {
    available,
    model: available ? model : null,
  };
}

/** Fetches and normalizes AI status; failures behave as unavailable AI. */
export async function fetchAiStatus(): Promise<NormalizedAiStatus> {
  try {
    const response = await apiFetch<unknown>("/api/ai/status");
    return normalizeAiStatus(response);
  } catch {
    return { available: false, model: null };
  }
}

/**
 * Shared client AI status loader. Pass `enabled: false` to wait until a view
 * needs the status (for example, the New Task wizard Review step).
 */
export function useAiStatus(options: { enabled?: boolean } = {}): AiStatusState {
  const enabled = options.enabled ?? true;
  const [state, setState] = useState<AiStatusState>({ status: "loading" });

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let cancelled = false;
    function load() {
      void fetchAiStatus().then((status) => {
        if (!cancelled) {
          setState({ status: "ready", available: status.available, model: status.model });
        }
      });
    }
    load();
    window.addEventListener(AI_STATUS_CHANGED_EVENT, load);
    return () => {
      cancelled = true;
      window.removeEventListener(AI_STATUS_CHANGED_EVENT, load);
    };
  }, [enabled]);

  return state;
}
