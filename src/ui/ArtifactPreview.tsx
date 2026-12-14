"use client";

import { isValidElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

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
      <div className="my-5 overflow-x-auto">
        <table {...props} />
      </div>
    );
  },
  a({ node, ...props }) {
    void node;
    return <a {...props} target="_blank" rel="noreferrer noopener" />;
  },
};

export function ArtifactPreview({ markdown }: { markdown: string }) {
  return (
    <div className="draft-prose">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {markdown}
      </ReactMarkdown>
    </div>
  );
}
