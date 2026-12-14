"use client";

import { useEffect, useId, useRef, useState } from "react";

import { useTheme } from "./theme";

type RenderState =
  | { key: string; status: "ready"; svg: string }
  | { key: string; status: "error"; message: string };

type DisplayState =
  | { status: "loading" }
  | { status: "ready"; svg: string }
  | { status: "error"; message: string };

const ERROR_MESSAGE =
  "This Mermaid diagram could not be rendered. Check the diagram source for syntax errors.";

const LIGHT_THEME_VARIABLES = {
  background: "#fcf9f2",
  primaryColor: "#e2eafa",
  primaryTextColor: "#1a2430",
  primaryBorderColor: "#1f4fb8",
  lineColor: "#4d5966",
  secondaryColor: "#f4eee2",
  tertiaryColor: "#fcf9f2",
  textColor: "#1a2430",
};

const DARK_THEME_VARIABLES = {
  background: "#1a2129",
  primaryColor: "#1d2b45",
  primaryTextColor: "#efe8da",
  primaryBorderColor: "#8db1ff",
  lineColor: "#adb6c0",
  secondaryColor: "#232c36",
  tertiaryColor: "#1a2129",
  textColor: "#efe8da",
};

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
        const dark = theme === "dark";
        const result = await enqueueRender(async () => {
          if (cancelled) {
            return null;
          }
          mermaid.initialize({
            startOnLoad: false,
            securityLevel: "strict",
            suppressErrorRendering: true,
            theme: dark ? "dark" : "neutral",
            fontFamily:
              '"Inter Variable", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
            themeVariables: dark ? DARK_THEME_VARIABLES : LIGHT_THEME_VARIABLES,
          });
          return mermaid.render(renderId, chart);
        });
        if (cancelled || result === null) {
          return;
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
