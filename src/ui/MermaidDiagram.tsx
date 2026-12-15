"use client";

import { useEffect, useId, useRef, useState } from "react";

import type { MermaidStatus } from "./mermaidStatus";
import { mermaidConfig, mermaidThemeVariables, readDocumentTokenReader } from "./mermaidTheme";
import { useTheme } from "./theme";

type SettledMermaidStatus = Exclude<MermaidStatus, "loading">;

type RenderState =
  | { key: string; status: Extract<SettledMermaidStatus, "ready">; svg: string }
  | { key: string; status: Extract<SettledMermaidStatus, "error">; message: string };

type DisplayState =
  | { status: Extract<MermaidStatus, "loading"> }
  | { status: Extract<SettledMermaidStatus, "ready">; svg: string }
  | { status: Extract<SettledMermaidStatus, "error">; message: string };

const ERROR_MESSAGE =
  "This Mermaid diagram could not be rendered. Check the diagram source for syntax errors.";

// Mermaid keeps configuration in module state, so renders are serialized to
// keep the active theme consistent when several diagrams mount or re-theme.
let renderQueue: Promise<unknown> = Promise.resolve();

function enqueueRender<T>(work: () => Promise<T>): Promise<T> {
  const run = renderQueue.then(work, work);
  renderQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function MermaidDiagram({ chart }: { chart: string }) {
  const { theme } = useTheme();
  const reactId = useId();
  const baseId = `daw-mermaid-${reactId.replace(/[^a-zA-Z0-9]/g, "") || "diagram"}`;
  const attemptRef = useRef(0);
  const renderKey = `${theme}:${chart}`;
  const [state, setState] = useState<RenderState>({ key: "", status: "ready", svg: "" });
  const displayState: DisplayState =
    state.key === renderKey ? state : { status: "loading" };

  useEffect(() => {
    let cancelled = false;
    attemptRef.current += 1;
    const renderId = `${baseId}-${attemptRef.current}`;

    async function renderDiagram() {
      try {
        const imported = await import("mermaid");
        if (cancelled) {
          return;
        }
        const mermaid = imported.default;
        // Read the live drafting-desk tokens after the theme class is applied so
        // the SVG uses the same palette as every other surface.
        const themeVariables = mermaidThemeVariables(readDocumentTokenReader());
        const result = await enqueueRender(async () => {
          if (cancelled) {
            return null;
          }
          mermaid.initialize(mermaidConfig(themeVariables));
          return mermaid.render(renderId, chart);
        });
        if (cancelled || result === null) {
          return;
        }
        if (typeof result.svg !== "string" || result.svg.trim().length === 0) {
          throw new Error("Mermaid returned an empty diagram.");
        }
        setState({ key: renderKey, status: "ready", svg: result.svg });
      } catch {
        if (cancelled) {
          return;
        }
        setState({ key: renderKey, status: "error", message: ERROR_MESSAGE });
      }
    }

    void renderDiagram();

    return () => {
      cancelled = true;
    };
  }, [baseId, chart, renderKey, theme]);

  return (
    <figure
      className="draft-mermaid"
      aria-label="Mermaid diagram"
      data-mermaid-diagram
      data-mermaid-status={displayState.status}
      data-mermaid-theme={theme}
    >
      {displayState.status === "loading" ? (
        <div className="draft-mermaid-loading" role="status">
          <span
            aria-hidden="true"
            className="draft-spinner h-3.5 w-3.5 rounded-full border-2 border-rule-strong border-t-primary"
          />
          <span>Rendering diagram…</span>
        </div>
      ) : null}

      {displayState.status === "ready" ? (
        <>
          <div
            className="draft-mermaid-canvas"
            data-mermaid-canvas
            role="group"
            aria-label="Diagram canvas (scroll horizontally to view the whole diagram)"
            tabIndex={0}
            dangerouslySetInnerHTML={{ __html: displayState.svg }}
          />
          <details className="draft-mermaid-details">
            <summary>Diagram source</summary>
            <pre className="draft-mermaid-source" data-mermaid-source>
              <code>{chart}</code>
            </pre>
          </details>
        </>
      ) : null}

      {displayState.status === "error" ? (
        <>
          <div className="draft-mermaid-error" role="alert">
            <strong className="font-semibold">Diagram could not be rendered.</strong>{" "}
            <span>{displayState.message}</span>
          </div>
          <p className="draft-mermaid-source-label">Diagram source</p>
          <pre className="draft-mermaid-source" data-mermaid-source>
            <code>{chart}</code>
          </pre>
        </>
      ) : null}
    </figure>
  );
}
