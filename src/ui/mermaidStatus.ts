export const MERMAID_STATUSES = ["loading", "ready", "error"] as const;

/** Lifecycle status exposed by a rendered Mermaid diagram. */
export type MermaidStatus = (typeof MERMAID_STATUSES)[number];

/** Narrows a DOM attribute value to a known Mermaid diagram status. */
export function parseMermaidStatus(value: string | null): MermaidStatus | null {
  return (MERMAID_STATUSES as readonly (string | null)[]).includes(value)
    ? (value as MermaidStatus)
    : null;
}
