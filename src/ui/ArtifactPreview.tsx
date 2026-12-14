"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const components: Components = {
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
