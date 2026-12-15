"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { apiFetch } from "./api";
import { useNavigationGuard } from "./navigationGuard";
import { ThemeToggle } from "./ThemeToggle";

interface AiStatusResponse {
  available: boolean;
  model: string | null;
}

type AiStatusState =
  | { status: "loading" }
  | { status: "ready"; available: boolean; model: string | null }
  | { status: "error" };

function AiStatusPill() {
  const [ai, setAi] = useState<AiStatusState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    apiFetch<AiStatusResponse>("/api/ai/status")
      .then((response) => {
        if (!cancelled) {
          setAi({ status: "ready", available: response.available, model: response.model });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAi({ status: "error" });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (ai.status === "loading") {
    return (
      <span className="inline-flex items-center gap-2 rounded-full border border-rule bg-surface px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-ink-muted sm:px-3 sm:text-[11px]">
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-rule-strong draft-pulse" />
        <span className="hidden sm:inline">Checking AI…</span>
        <span className="sm:hidden">AI…</span>
      </span>
    );
  }

  if (ai.status === "ready" && ai.available) {
    return (
      <span
        className="inline-flex min-w-0 items-center gap-2 rounded-full border border-rule bg-surface px-2.5 py-1 font-mono text-[10px] tracking-[0.04em] text-ink-muted sm:px-3 sm:text-[11px]"
        title={ai.model ? `AI Provider configured: ${ai.model}` : "AI Provider configured"}
        aria-label={ai.model ? `AI available: ${ai.model}` : "AI available"}
      >
        <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" />
        <span className="truncate">
          <span className="hidden sm:inline">AI available · </span>
          {ai.model ?? "configured"}
        </span>
      </span>
    );
  }

  return (
    <span
      className="inline-flex shrink-0 items-center gap-2 rounded-full border border-rule bg-surface px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-ink-muted sm:px-3 sm:text-[11px]"
      aria-label="AI unavailable"
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-rule-strong" />
      <span className="hidden sm:inline">AI unavailable</span>
      <span className="sm:hidden">No AI</span>
    </span>
  );
}

export function AppHeader() {
  const router = useRouter();
  const { guardNavigation } = useNavigationGuard();

  return (
    <header className="sticky top-0 z-30 border-b border-rule bg-paper/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          aria-label="Domain Architect Workbench — dashboard"
          onClick={(event) => {
            if (
              event.button !== 0 ||
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey
            ) {
              return;
            }
            const handled = guardNavigation(() => router.push("/"));
            if (handled) {
              event.preventDefault();
            }
          }}
          className="flex min-w-0 items-center gap-2.5 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus sm:gap-3"
        >
          <span
            aria-hidden="true"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-sm border border-ink bg-surface font-serif text-sm font-semibold text-ink shadow-[2px_2px_0_var(--rule-strong)]"
          >
            DA
          </span>
          <span className="flex min-w-0 flex-col leading-none">
            <span className="font-serif text-[15px] font-semibold leading-[1.08] tracking-tight text-ink sm:text-lg">
              <span className="block sm:inline">Domain Architect </span>
              <span className="block sm:inline">Workbench</span>
            </span>
            <span className="mt-1 hidden font-mono text-[9px] uppercase tracking-[0.18em] text-ink-muted md:block">
              Drafting desk · local first
            </span>
          </span>
        </Link>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <AiStatusPill />
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
