"use client";

import { Component, isValidElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { Callout } from "./Callout";
import { MermaidDiagram } from "./MermaidDiagram";

function textContent(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(textContent).join("");
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return textContent(node.props.children);
  }
  return "";
}

function mermaidSourceFromPre(children: ReactNode): string | null {
  const candidates = Array.isArray(children) ? children : [children];
  for (const child of candidates) {
    if (!isValidElement<{ className?: string; children?: ReactNode }>(child)) {
      continue;
    }
    const className = typeof child.props.className === "string" ? child.props.className : "";
    if (!/(^|\s)language-mermaid(\s|$)/.test(className)) {
      continue;
    }
    const source = textContent(child.props.children).replace(/\n$/, "");
    return source.trim().length > 0 ? source : null;
  }
  return null;
}

const components: Components = {
  pre({ node, children, ...props }) {
    void node;
    const source = mermaidSourceFromPre(children);
    if (source !== null) {
      return <MermaidDiagram chart={source} />;
    }
    return <pre {...props}>{children}</pre>;
  },
  table({ node, ...props }) {
    void node;
    return (
      <div
        className="draft-table-scroll my-5 overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        role="region"
        aria-label="Table (scroll horizontally to view all columns)"
        tabIndex={0}
      >
        <table {...props} />
      </div>
    );
  },
  a({ node, ...props }) {
    void node;
    return <a {...props} target="_blank" rel="noreferrer noopener" />;
  },
};

/**
 * Last-resort guard for the Markdown preview. Mermaid failures are already
 * handled inside MermaidDiagram; this boundary keeps an unexpected Markdown
 * render failure from taking down the workspace and shows the source instead.
 */
class PreviewErrorBoundary extends Component<
  { markdown: string; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidUpdate(previous: { markdown: string }): void {
    if (this.state.failed && previous.markdown !== this.props.markdown) {
      this.setState({ failed: false });
    }
  }

  render(): ReactNode {
    if (!this.state.failed) {
      return this.props.children;
    }
    return (
      <div className="space-y-4">
        <Callout tone="error" role="alert">
          <p className="font-semibold">This Artifact preview could not be rendered.</p>
          <p className="mt-1">
            The Markdown source is shown below. Correct the source, then preview or save again.
          </p>
        </Callout>
        <pre
          data-preview-source
          className="max-h-96 overflow-auto rounded-md border border-rule bg-surface-muted p-4 font-mono text-[13px] leading-relaxed text-ink"
        >
          <code>{this.props.markdown}</code>
        </pre>
      </div>
    );
  }
}

export function ArtifactPreview({ markdown }: { markdown: string }) {
  return (
    <div className="draft-prose">
      <PreviewErrorBoundary markdown={markdown}>
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
          {markdown}
        </ReactMarkdown>
      </PreviewErrorBoundary>
    </div>
  );
}
